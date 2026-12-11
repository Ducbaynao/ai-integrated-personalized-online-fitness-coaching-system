package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiFeatureDisabledException;
import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionWarning;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodyDraftPayload;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodySaveMode;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.NormalizedExtractionResult;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.NormalizedFieldView;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.PriorReportContext;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ServerProvenance;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportService;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort.InbodyReportSnapshot;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * WF-18 production ACCEPT handler for INBODY_EXTRACT drafts.
 * Code-only (0 LLM/Vision calls); validates authoritatively via InbodyExtractionValidatorService
 * and delegates persistence to InbodyReportCommandPort inside the caller's transaction.
 */
@Component
public class InbodyExtractAcceptHandler implements WorkflowAcceptHandler {

    private final InbodyReportCommandPort inbodyReportCommandPort;
    private final InbodyExtractionValidatorService validator;
    private final ObjectProvider<ExerciseImageMediaPort> mediaPortProvider;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final boolean inbodyConfirmEnabled;

    @Autowired
    public InbodyExtractAcceptHandler(
            InbodyReportCommandPort inbodyReportCommandPort,
            InbodyExtractionValidatorService validator,
            ObjectProvider<ExerciseImageMediaPort> mediaPortProvider,
            ObjectMapper objectMapper,
            Clock clock,
            @Value("${ai.workflow.inbody-confirm-enabled:false}") boolean inbodyConfirmEnabled
    ) {
        this.inbodyReportCommandPort = inbodyReportCommandPort;
        this.validator = validator;
        this.mediaPortProvider = mediaPortProvider;
        this.objectMapper = objectMapper;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.inbodyConfirmEnabled = inbodyConfirmEnabled;
    }

    @Override
    public WorkflowType supportedType() {
        return WorkflowType.INBODY_EXTRACT;
    }

    @Override
    public Map<String, Object> accept(AcceptContext context) {
        if (!inbodyConfirmEnabled) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                    "Tính năng xác nhận lưu phiếu InBody hiện đang tắt.");
        }
        if (context == null || context.actorId() == null || !context.actorId().equals(context.subjectId())
                || !"STUDENT".equalsIgnoreCase(context.actorRole())) {
            throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_COACHING_AUTHORITY_DENIED",
                    "Chỉ chủ sở hữu phiếu InBody mới có quyền xác nhận lưu vào hồ sơ.");
        }

        Map<String, Object> payload = context.payload() != null ? context.payload() : Map.of();
        Map<String, Object> sourceVersions = context.sourceVersions() != null ? context.sourceVersions() : Map.of();

        // Check source media ownership & CLEAN scan status if mediaId is attached
        UUID mediaId = resolveMediaId(payload, context.references());
        if (mediaId != null) {
            ExerciseImageMediaPort mediaPort = mediaPortProvider != null ? mediaPortProvider.getIfAvailable() : null;
            if (mediaPort == null || !mediaPort.isOwnedCleanMediaWithPurpose(
                    mediaId, context.actorId(), ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE)) {
                throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_ACCESS_DENIED",
                        "Ảnh phiếu InBody nguồn không còn hợp lệ hoặc không thuộc quyền sở hữu.");
            }
        }

        Object rawVer = sourceVersions.get("inbodyReportVersion");
        if (!(rawVer instanceof Number verNum)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                    "Bản nháp chưa gắn phiên bản phiếu InBody nguồn; vui lòng làm mới nguồn trước khi xác nhận.");
        }
        long expectedVersion = verNum.longValue();

        ExtractionStatus extractionStatus = parseExtractionStatus(payload.get("extractionStatus"));
        if (extractionStatus == ExtractionStatus.NEEDS_BETTER_IMAGE
                || extractionStatus == ExtractionStatus.NOT_INBODY_REPORT
                || extractionStatus == ExtractionStatus.OPERATIONAL_ERROR) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Không thể lưu phiếu InBody từ ảnh chưa đạt hoặc lỗi trích xuất.");
        }

        InbodySaveMode saveMode = resolveSaveMode(context.saveMode(), payload.get("saveMode"));
        boolean sameDateConfirmed = Boolean.TRUE.equals(payload.get("sameDateSessionConfirmed"));

        String extractedMeasuredAt = payload.get("measuredAt") != null ? String.valueOf(payload.get("measuredAt")) : null;
        Map<String, String> extractedFields = convertStringMap(payload.get("extractedFields"));
        Map<String, NormalizedFieldView> observedFields = payload.get("observedFields") != null
                ? objectMapper.convertValue(payload.get("observedFields"),
                        new TypeReference<Map<String, NormalizedFieldView>>() {})
                : Map.of();
        Object rawHistory = payload.get("history") != null ? payload.get("history") : payload.get("historyRows");
        List<Map<String, String>> historyRows = rawHistory != null
                ? objectMapper.convertValue(rawHistory,
                        new TypeReference<List<Map<String, String>>>() {})
                : List.of();
        List<String> unreadableFields = payload.get("unreadableFields") instanceof Collection<?> c
                ? c.stream().map(String::valueOf).toList() : List.of();
        List<ExtractionWarning> warnings = payload.get("warnings") != null
                ? objectMapper.convertValue(payload.get("warnings"),
                        new TypeReference<List<ExtractionWarning>>() {})
                : List.of();
        ServerProvenance serverProvenance = payload.get("provenance") != null
                ? objectMapper.convertValue(payload.get("provenance"), ServerProvenance.class)
                : null;

        NormalizedExtractionResult extraction = new NormalizedExtractionResult(
                extractionStatus,
                extractedMeasuredAt,
                extractedFields,
                observedFields,
                historyRows,
                unreadableFields,
                warnings,
                serverProvenance
        );

        PriorReportContext priorReport = sourceVersions.get("inbodyPriorReport") != null
                ? objectMapper.convertValue(sourceVersions.get("inbodyPriorReport"), PriorReportContext.class)
                : null;
        Map<String, String> userEditedFields = convertStringMap(payload.get("userEditedFields"));
        Set<String> userClearedFields = new LinkedHashSet<>();
        if (payload.get("userClearedFields") instanceof Collection<?> cleared) {
            cleared.forEach(item -> {
                if (item != null) userClearedFields.add(String.valueOf(item));
            });
        }

        InbodyDraftPayload rebuilt = validator.buildAndValidateDraftPayload(
                extraction,
                saveMode,
                priorReport,
                userEditedFields,
                userClearedFields,
                sameDateConfirmed
        );

        String effectiveMeasuredAt = rebuilt.mergedFields() != null ? rebuilt.mergedFields().get("measuredAt") : null;
        if (effectiveMeasuredAt == null || effectiveMeasuredAt.isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Thiếu ngày giờ đo (measuredAt) hợp lệ; không thể tự lấy ngày tải ảnh.");
        }
        long validMetricCount = rebuilt.mergedFields() != null
                ? rebuilt.mergedFields().keySet().stream().filter(k -> !"measuredAt".equals(k)).count()
                : 0;
        if (validMetricCount == 0) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Không có chỉ số InBody hợp lệ nào để lưu.");
        }
        if (rebuilt.sameDateSessionConfirmationRequired() && !rebuilt.sameDateSessionConfirmed()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Cùng ngày đo nhưng khác giờ với phiếu trước; cần xác nhận rõ trước khi lưu.");
        }

        String confirmedAt = Instant.now(clock).toString();
        Map<String, Object> provenanceMeta = buildReportProvenance(
                context, saveMode, mediaId, serverProvenance, rebuilt, effectiveMeasuredAt, confirmedAt, priorReport);

        InbodyReportSnapshot saved;
        try {
            saved = inbodyReportCommandPort.saveConfirmedReport(
                    context.actorId(),
                    expectedVersion,
                    context.childCommandKey(),
                    rebuilt.mergedFields(),
                    rebuilt.history(),
                    provenanceMeta
            );
        } catch (InbodyReportService.Failure ex) {
            if (ex.status == 409) {
                String code = "INBODY_COMMAND_CONFLICT".equals(ex.code)
                        ? "WF_COMMAND_CONFLICT"
                        : "WF_SOURCE_VERSION_CONFLICT";
                throw new AiWorkflowException(HttpStatus.CONFLICT, code,
                        "Phiếu InBody nguồn đã thay đổi trong lúc kiểm tra. Vui lòng tải lại trước khi xác nhận.");
            }
            if (ex.status == 403) {
                throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_ACCESS_DENIED",
                        "Tài khoản không còn quyền lưu phiếu InBody.");
            }
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Dữ liệu phiếu InBody không hợp lệ theo ràng buộc miền (" + ex.code + ").");
        }

        Map<String, Object> domainResult = new LinkedHashMap<>();
        domainResult.put("reportId", saved.id().toString());
        domainResult.put("version", saved.version());
        domainResult.put("savedAt", saved.savedAt());
        domainResult.put("saveMode", saveMode.name());
        domainResult.put("measuredAt", effectiveMeasuredAt);
        domainResult.put("provenance", provenanceMeta);
        return domainResult;
    }

    private static UUID resolveMediaId(Map<String, Object> payload, Map<String, Object> references) {
        if (payload.get("provenance") instanceof Map<?, ?> prov && prov.get("mediaId") != null) {
            try {
                return UUID.fromString(String.valueOf(prov.get("mediaId")));
            } catch (IllegalArgumentException ignored) {
                // fall through
            }
        }
        if (references != null && references.get("mediaIds") instanceof Collection<?> ids) {
            for (Object item : ids) {
                if (item != null) {
                    try {
                        return UUID.fromString(String.valueOf(item));
                    } catch (IllegalArgumentException ignored) {
                        // ignore
                    }
                }
            }
        }
        return null;
    }

    private static ExtractionStatus parseExtractionStatus(Object raw) {
        if (raw == null) return ExtractionStatus.PARTIAL;
        try {
            return ExtractionStatus.valueOf(String.valueOf(raw));
        } catch (IllegalArgumentException ex) {
            return ExtractionStatus.PARTIAL;
        }
    }

    private static InbodySaveMode resolveSaveMode(String requestMode, Object payloadMode) {
        String candidate = requestMode != null && !requestMode.isBlank()
                ? requestMode
                : (payloadMode != null ? String.valueOf(payloadMode) : InbodySaveMode.INBODY_NEW_VERSION.name());
        try {
            return InbodySaveMode.valueOf(candidate);
        } catch (IllegalArgumentException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Chế độ lưu phiếu InBody không hợp lệ.");
        }
    }

    private static Map<String, String> convertStringMap(Object raw) {
        if (!(raw instanceof Map<?, ?> m)) {
            return Map.of();
        }
        Map<String, String> out = new LinkedHashMap<>();
        m.forEach((k, v) -> {
            if (v != null) {
                out.put(String.valueOf(k), String.valueOf(v));
            }
        });
        return out;
    }

    private static Map<String, Object> buildReportProvenance(
            AcceptContext context,
            InbodySaveMode saveMode,
            UUID mediaId,
            ServerProvenance serverProvenance,
            InbodyDraftPayload rebuilt,
            String measuredAt,
            String confirmedAt,
            PriorReportContext priorReport
    ) {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("draftId", context.draftId().toString());
        meta.put("draftRevision", context.revision());
        meta.put("saveMode", saveMode.name());
        meta.put("measuredAt", measuredAt);
        meta.put("confirmedAt", confirmedAt);
        if (mediaId != null) meta.put("mediaId", mediaId.toString());
        if (serverProvenance != null) {
            if (serverProvenance.mediaSha256() != null) meta.put("mediaSha256", serverProvenance.mediaSha256());
            if (serverProvenance.provider() != null) meta.put("provider", serverProvenance.provider());
            if (serverProvenance.modelVersion() != null) meta.put("model", serverProvenance.modelVersion());
            if (serverProvenance.promptVersion() != null) meta.put("promptVersion", serverProvenance.promptVersion());
            if (serverProvenance.schemaVersion() != null) meta.put("schemaVersion", serverProvenance.schemaVersion());
            if (serverProvenance.extractedAt() != null) meta.put("extractedAt", serverProvenance.extractedAt().toString());
        }
        if (priorReport != null) {
            if (priorReport.reportId() != null) meta.put("sourceReportId", priorReport.reportId().toString());
            meta.put("sourceReportVersion", priorReport.version());
        }
        meta.put("sameDateSessionConfirmed", rebuilt.sameDateSessionConfirmed());
        meta.put("extractedFieldKeys", rebuilt.extractedFields() != null ? List.copyOf(rebuilt.extractedFields().keySet()) : List.of());
        meta.put("userEditedFieldKeys", rebuilt.userEditedFields() != null ? List.copyOf(rebuilt.userEditedFields().keySet()) : List.of());
        meta.put("userClearedFieldKeys", rebuilt.userClearedFields() != null ? List.copyOf(rebuilt.userClearedFields()) : List.of());
        meta.put("preservedPriorFieldKeys", rebuilt.preservedPriorFields() != null ? List.copyOf(rebuilt.preservedPriorFields().keySet()) : List.of());
        return meta;
    }
}
