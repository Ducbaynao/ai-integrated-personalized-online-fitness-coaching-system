package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier.FallbackClassification;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.ResolutionMethod;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowCapabilityStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoute;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoutingDecision;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepMetric;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepType;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * WF-09 code-first workflow router.
 * Runs exclusively in Spring Boot so Spring and FastAPI never maintain conflicting routers.
 * Reuses {@link AgentDateResolver} and invokes controlled fallback only when code cannot classify
 * and operation budget permits.
 */
@Component
public class AgentWorkflowRouter {

    private static final Set<WorkflowRoute> ALLOWED_FALLBACK_ROUTES = Set.of(
            WorkflowRoute.KNOWLEDGE_QUERY,
            WorkflowRoute.NEEDS_CLARIFICATION
    );

    private static final Set<String> ALLOWED_TOOLS = Set.of(
            "search_knowledge",
            "get_current_plan",
            "get_progress_summary",
            "get_availability",
            "recognize_exercise_image"
    );

    private static final Pattern INBODY_INTENT_PATTERN = Pattern.compile(
            "(?:inbody|phiếu\\s+(?:inbody|đo\\s+cơ\\s+thể)|đọc\\s+phiếu|trích\\s+xuất\\s+phiếu)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern EXERCISE_ID_INTENT_PATTERN = Pattern.compile(
            "(?:bài\\s+này\\s+tên\\s+gì|đây\\s+là\\s+bài\\s+gì|nhận\\s+diện\\s+(?:ảnh|bài)|bài\\s+tập\\s+này)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern DRAFT_ACTION_PATTERN = Pattern.compile(
            "^(?:đồng\\s+ý|ok|okay|lưu\\s+đi|lưu\\s+vào\\s+kho|xác\\s+nhận(?:\\s+lưu)?|chấp\\s+nhận|từ\\s+chối|hủy|huỷ|cancel|reject|accept)(?:\\b|[\\s.,!?:]+|$)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern DRAFT_REJECT_PATTERN = Pattern.compile(
            "\\b(?:từ\\s+chối|reject)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern DRAFT_CANCEL_PATTERN = Pattern.compile(
            "\\b(?:hủy|huỷ|cancel)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern UUID_PATTERN = Pattern.compile(
            "\\b([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\b");

    private static final Pattern REVISION_PATTERN = Pattern.compile(
            "\\b(?:rev|revision|phiên\\s+bản)\\s*[#:]?\\s*(\\d+)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern PLAN_DAY_PATCH_PATTERN = Pattern.compile(
            "(?:(?:thêm|bổ\\s+sung|chèn|đưa|cho|xếp|gắn)(?:\\s+(?:bài(?:\\s+tập)?(?:\\s+(?:này|vừa\\s+rồi|trước|đó))?|động\\s+tác(?:\\s+(?:này|vừa\\s+rồi))?))?\\s+(?:vào|cho|trong)"
                    + "|(?:thêm|bổ\\s+sung|chèn)\\b"
                    + "|(?:bài(?:\\s+tập)?\\s+(?:này|vừa\\s+rồi|trước|đó)|động\\s+tác\\s+(?:này|vừa\\s+rồi))\\s+(?:vào|cho|trong)\\b"
                    + "|(?:tôi|mình)?\\s*(?:muốn|định|sẽ|cần|tính)\\s+tập\\b"
                    + "|(?:^|[\\s,])(?:hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai(?!\\s+mốt)|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn)\\s+(?:tôi|mình)\\s+(?:muốn\\s+|định\\s+|sẽ\\s+|cần\\s+)?tập\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private AgentResolvedPeriod proposalPeriod(String message, AgentTimeContext clock) {
        var calendar=dateResolver.resolveCalendar(message,clock);
        if (clock==null || calendar.status()==AgentResolvedPeriod.Status.INVALID
                || message.toLowerCase(java.util.Locale.ROOT).contains("tháng") && calendar.clarificationReason()!=null
                && calendar.clarificationReason().startsWith("WF_O")) return calendar;
        return PlanTime.parse(message,clock,dateResolver).resolve(clock,null);
    }

    private static boolean dayPatchIntent(String text) {
        String lower=text.toLowerCase(java.util.Locale.ROOT);
        if (lower.matches("(?sU).*\\b(?:buổi|bữa|thực đơn|ngày thứ|bận|trừ|không rảnh|không tập)\\b.*")
                || lower.matches("(?sU).*(?:mỗi|một|/) *tuần\\b.*")) return false;
        var action=PLAN_DAY_PATCH_PATTERN.matcher(lower);
        if (!action.find()) return false;
        // A named exercise or a reference to an existing exercise is required.
        if (lower.matches("(?sU).*\\b(?:bài|động tác)\\b.*")) return true;
        String target=lower.substring(action.end()).strip();
        return target.matches("(?sU)\\p{L}.*")
                && !target.matches("(?sU)^(?:tại|ở|vào|lúc|trong|ngày|mai|thứ|hôm|với|bằng|để|giảm cân|tăng cơ)\\b.*");
    }

    static boolean explicitDayPatch(String lower) {
        return !createsPlan(lower) && dayPatchIntent(lower)
                && lower.matches("(?sU).*\\b(?:mai|hôm nay|ngày kia|thứ (?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ nhật|[0-9]{1,2}/[0-9]{1,2})\\b.*");
    }

    static boolean createsPlan(String text) {
        String normalized=text.toLowerCase(java.util.Locale.ROOT).trim();
        return PLAN_RANGE_CREATE_PATTERN.matcher(text).find()
                || normalized.matches("(?s)^(?:tôi |mình )?muốn tập (?:gym |tại nhà |ở nhà )?(?:trong )?[1-9][0-9]? (?:ngày|tuần)\\b.*")
                    && !normalized.endsWith("?")
                || (normalized.startsWith("tập ") && !normalized.contains("?")
                    && normalized.matches("(?s).*\\b(?:buổi|ngày) (?:mỗi|một) tuần\\b.*")
                    && normalized.matches("(?s).*\\b(?:trong|kéo dài)\\b.*"));
    }

    enum PlanContent { WORKOUT, MEALS, BOTH }

    // Scope selection is a complete reply. A location, a question or a cancellation is not a choice.
    static java.util.Optional<PlanContent> scopeChoice(String message) {
        String text = message.toLowerCase(java.util.Locale.ROOT).strip()
                .replaceAll("\\s+", " ")
                .replaceFirst("[.!]+$", "")
                .replaceFirst("^(?:tôi |mình )?(?:muốn |chọn )?", "")
                .replaceFirst("(?: (?:thôi|nhé|nha|ạ)){1,2}$", "");
        if (text.matches("chỉ tập(?:,? không (?:cần )?(?:ăn uống|thực đơn))?")) {
            return java.util.Optional.of(PlanContent.WORKOUT);
        }
        if (text.matches("tập (?:và ăn|kèm thực đơn)|cả (?:hai|thực đơn)")) {
            return java.util.Optional.of(PlanContent.BOTH);
        }
        return java.util.Optional.empty();
    }

    static PlanContent planContent(String message) {
        var choice = scopeChoice(message);
        if (choice.isPresent()) return choice.get();
        String text = message.toLowerCase(java.util.Locale.ROOT);
        boolean meals = text.matches("(?s).*(tập và ăn|thực đơn|ăn uống|bữa ăn|chế độ ăn|meal plan|dinh dưỡng).*");
        boolean workout = text.matches("(?s).*(giáo án kèm thực đơn|tập và ăn|lịch tập|tập luyện|bài tập|gym).*");
        if (text.matches("(?s).*(chỉ tập(?=\\s*(?:[,!.]|thôi|nhé|$))|không (cần )?(thực đơn|ăn uống|bữa ăn)).*")) return PlanContent.WORKOUT;
        if (text.matches("(?s).*(chỉ (cần )?(thực đơn|ăn uống|chế độ ăn)|không (cần )?(lịch tập|tập luyện)).*")) return PlanContent.MEALS;
        if (meals && workout) return PlanContent.BOTH;
        if (meals) return PlanContent.MEALS;
        return text.contains("giáo án") && !workout ? PlanContent.BOTH : PlanContent.WORKOUT;
    }

    private static final Pattern PLAN_RANGE_CREATE_PATTERN = Pattern.compile(
            "(?:lập|tạo|lên|sinh|thiết\\s+kế|đề\\s+xuất|gợi\\s+ý|xin|muốn có)\\s+(?:khác )?(?:cho\\s+(?:tôi|mình)\\s+)?(?:một\\s+)?(?:giáo\\s+án|lịch\\s+tập|lịch|kế\\s+hoạch)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern NUTRITION_MEAL_PLAN_PATTERN = Pattern.compile(
            "(?:(?:lập|tạo|lên|đ[ềể]\\s+xuất|gợi\\s+ý|sinh|thiết\\s+kế)\\s+(?:cho\\s+(?:tôi|mình)\\s+)?(?:(?:cả|luôn|kèm|thêm)\\s+)?(?:thực\\s+đơn|menu\\s+(?:ăn|dinh\\s+dưỡng)|bữa\\s+ăn)"
                    + "|\\b(?:meal\\s+plan|daily\\s+menu)\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    static boolean requestsCompanionMeals(String lower) {
        return planContent(lower) == PlanContent.MEALS
                && NUTRITION_MEAL_PLAN_PATTERN.matcher(lower).find()
                && !lower.matches("(?sU).*\\b(?:riêng|mới|khác|đừng|khỏi|(?:không|chưa|ko|k) (?:cần|muốn|lên|lập|tạo))\\b.*")
                && !lower.contains("?");
    }

    private static final Pattern KNOWLEDGE_OR_READ_PATTERN = Pattern.compile(
            "(?:gì|nào|bao\\s+nhiêu|thế\\s+nào|như\\s+thế\\s+nào|tại\\s+sao|có\\s+nên|có\\s+bị|không\\s*\\?|\\?$"
                    + "|tiến\\s+độ|lịch\\s+hiện\\s+tại|lịch\\s+rảnh|kế\\s+hoạch\\s+hiện\\s+tại|tập\\s+gym|mức\\s+tạ|ngủ|nước|protein|dinh\\s+dưỡng|hồi\\s+phục|mất\\s+cơ"
                    + "|\\b(?:what|how|why|when|should|progress|schedule|plan|availability|workout|gym|protein|calories)\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private final AgentDateResolver dateResolver;
    private final ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider;
    private final boolean exerciseImageEnabled;
    private final boolean inbodyExtractEnabled;
    private final boolean nutritionMealPlanEnabled;

    @Autowired
    public AgentWorkflowRouter(
            AgentDateResolver dateResolver,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            @Value("${ai.exercise-image.enabled:false}") boolean exerciseImageEnabled,
            @Value("${ai.workflow.inbody-extract-enabled:false}") boolean inbodyExtractEnabled,
            @Value("${ai.workflow.nutrition-meal-plan-enabled:false}") boolean nutritionMealPlanEnabled
    ) {
        this.dateResolver = dateResolver != null ? dateResolver : new AgentDateResolver();
        this.fallbackClassifierProvider = fallbackClassifierProvider;
        this.exerciseImageEnabled = exerciseImageEnabled;
        this.inbodyExtractEnabled = inbodyExtractEnabled;
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
    }

    public AgentWorkflowRouter(
            AgentDateResolver dateResolver,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            boolean exerciseImageEnabled,
            boolean inbodyExtractEnabled
    ) {
        this(dateResolver, fallbackClassifierProvider, exerciseImageEnabled, inbodyExtractEnabled, false);
    }

    public AgentWorkflowRouter(
            AgentDateResolver dateResolver,
            WorkflowIntentFallbackClassifier fallbackClassifier,
            boolean exerciseImageEnabled
    ) {
        this(dateResolver, fallbackClassifier, exerciseImageEnabled, false, false);
    }

    public AgentWorkflowRouter(
            AgentDateResolver dateResolver,
            WorkflowIntentFallbackClassifier fallbackClassifier,
            boolean exerciseImageEnabled,
            boolean inbodyExtractEnabled
    ) {
        this(dateResolver, fallbackClassifier, exerciseImageEnabled, inbodyExtractEnabled, false);
    }

    public AgentWorkflowRouter(
            AgentDateResolver dateResolver,
            WorkflowIntentFallbackClassifier fallbackClassifier,
            boolean exerciseImageEnabled,
            boolean inbodyExtractEnabled,
            boolean nutritionMealPlanEnabled
    ) {
        this.dateResolver = dateResolver != null ? dateResolver : new AgentDateResolver();
        this.fallbackClassifierProvider = fallbackClassifier == null ? null : new ObjectProvider<>() {
            @Override public WorkflowIntentFallbackClassifier getObject(Object... args) { return fallbackClassifier; }
            @Override public WorkflowIntentFallbackClassifier getIfAvailable() { return fallbackClassifier; }
            @Override public WorkflowIntentFallbackClassifier getIfUnique() { return fallbackClassifier; }
            @Override public WorkflowIntentFallbackClassifier getObject() { return fallbackClassifier; }
        };
        this.exerciseImageEnabled = exerciseImageEnabled;
        this.inbodyExtractEnabled = inbodyExtractEnabled;
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
    }

    public static boolean isInbodyIntent(String rawMessage, boolean hasAttachedMedia) {
        if (rawMessage == null) {
            return false;
        }
        String msg = rawMessage.trim();
        return INBODY_INTENT_PATTERN.matcher(msg).find()
                && (!KNOWLEDGE_OR_READ_PATTERN.matcher(msg).find()
                || hasAttachedMedia
                || msg.toLowerCase(Locale.ROOT).contains("phiếu"));
    }

    public WorkflowRoutingDecision route(
            String rawMessage,
            boolean hasAttachedMedia,
            AgentTimeContext timeContext,
            WorkflowOperationBudget budget,
            Supplier<List<UUID>> openDraftIdsSupplier
    ) {
        long t0 = System.nanoTime();
        String msg = rawMessage != null ? rawMessage.trim() : "";

        // 1. Explicit draft confirmation / cancel / reject in chat (code-only, 0 LLM calls)
        if (!hasAttachedMedia && !PlanIntent.readOnly(msg.toLowerCase(Locale.ROOT)) && DRAFT_ACTION_PATTERN.matcher(msg).find()) {
            return routeDraftCommand(msg, openDraftIdsSupplier, t0);
        }

        // 2. InBody workflow (never routes to exercise image recognizer)
        if (isInbodyIntent(msg, hasAttachedMedia)) {
            if (!hasAttachedMedia) {
                return codeDecision(WorkflowRoute.INBODY_EXTRACT, null, ResolutionMethod.CLARIFICATION,
                        WorkflowCapabilityStatus.NEEDS_USER_DATA, null, null, null, null,
                        "WF_VALIDATION_FAILED",
                        "Vui lòng tải lên ảnh phiếu InBody để trích xuất dữ liệu.",
                        "Bạn vui lòng đính kèm ảnh phiếu InBody để bắt đầu trích xuất.", t0);
            }
            if (!inbodyExtractEnabled) {
                return codeDecision(WorkflowRoute.INBODY_EXTRACT, null, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.FEATURE_DISABLED, null, null, null, null,
                        "WF_FEATURE_DISABLED",
                        "Tính năng trích xuất ảnh phiếu InBody hiện đang tắt.",
                        null, t0);
            }
            return codeDecision(WorkflowRoute.INBODY_EXTRACT, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED, null, null, null, null,
                    "NONE",
                    "Route trích xuất ảnh phiếu InBody.",
                    null, t0);
        }

        boolean schedulingIntent = dateResolver.isSchedulingIntent(msg);

        // 3. Attached exercise image (supports pure ID, knowledge+date note, or combined ID + scheduling)
        if (hasAttachedMedia) {
            if (!exerciseImageEnabled) {
                return codeDecision(WorkflowRoute.EXERCISE_IDENTIFY, null, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.FEATURE_DISABLED, null, null, null, null,
                        "WF_FEATURE_DISABLED",
                        "Tính năng nhận diện ảnh bài tập hiện đang tắt.",
                        null, t0);
            }
            if (schedulingIntent) {
                AgentResolvedPeriod period = dateResolver.resolve(msg, timeContext);
                if (period.status() == AgentResolvedPeriod.Status.NEEDS_CLARIFICATION
                        || period.status() == AgentResolvedPeriod.Status.INVALID) {
                    return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, WorkflowRoute.EXERCISE_IDENTIFY,
                            ResolutionMethod.CLARIFICATION, WorkflowCapabilityStatus.NEEDS_USER_DATA, period,
                            null, null, null,
                            period.clarificationReason() != null ? period.clarificationReason() : "CLARIFICATION_REQUIRED",
                            period.clarificationQuestion(), period.clarificationQuestion(), t0);
                }
                WorkflowRoute secondary = classifySchedulingRoute(msg);
                return codeDecision(WorkflowRoute.EXERCISE_IDENTIFY, secondary, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.SUPPORTED, period, null, null, null,
                        "NONE", "Route ảnh bài tập kết hợp ngữ cảnh ngày đã xác định.", null, t0);
            }
            return codeDecision(WorkflowRoute.EXERCISE_IDENTIFY, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED, AgentResolvedPeriod.noDateExpression(),
                    null, null, null, "NONE", "Route nhận diện ảnh bài tập.", null, t0);
        }

        // 4. Exercise identification asked without media
        if (EXERCISE_ID_INTENT_PATTERN.matcher(msg).find() && !schedulingIntent) {
            if (!exerciseImageEnabled) {
                return codeDecision(WorkflowRoute.EXERCISE_IDENTIFY, null, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.FEATURE_DISABLED, null, null, null, null,
                        "WF_FEATURE_DISABLED", "Tính năng nhận diện ảnh bài tập hiện đang tắt.", null, t0);
            }
            return codeDecision(WorkflowRoute.EXERCISE_IDENTIFY, null, ResolutionMethod.CLARIFICATION,
                    WorkflowCapabilityStatus.NEEDS_USER_DATA, null, null, null, null,
                    "WF_VALIDATION_FAILED",
                    "Vui lòng đính kèm ảnh bài tập để hệ thống nhận diện.",
                    "Bạn vui lòng gửi kèm ảnh bài tập cần nhận diện.", t0);
        }

        if (!hasAttachedMedia && PlanIntent.readOnly(msg.toLowerCase(java.util.Locale.ROOT))) {
            return codeDecision(WorkflowRoute.KNOWLEDGE_QUERY,null,ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED,dateResolver.resolve(msg,timeContext),
                    null,null,null,"NONE","Hỏi thông tin.",null,t0);
        }
        // 4.5 Nutrition meal plan proposal (WF-26, WF-O02 L2; reuses WF-06 AgentDateResolver)
        PlanContent content = planContent(msg);
        boolean createPlan = createsPlan(msg);
        boolean requestMeals = NUTRITION_MEAL_PLAN_PATTERN.matcher(msg).find()
                || msg.toLowerCase(java.util.Locale.ROOT).contains("chỉ cần chế độ ăn");
        if (!hasAttachedMedia && ((requestMeals && content != PlanContent.BOTH)
                || (createPlan && content == PlanContent.MEALS))) {
            AgentResolvedPeriod period = createPlan || requestMeals ? proposalPeriod(msg, timeContext) : dateResolver.resolve(msg, timeContext);
            if (period.status() == AgentResolvedPeriod.Status.NO_DATE_EXPRESSION && timeContext != null) {
                period = AgentResolvedPeriod.resolved(timeContext.localToday(), timeContext.localToday().plusDays(3),
                        timeContext, msg, "DEFAULT_MEAL_THREE_DAYS_FROM_TODAY");
            }
            if (period.status() != AgentResolvedPeriod.Status.RESOLVED
                    || period.startDate() == null || period.endExclusive() == null) {
                String q = (period.clarificationQuestion() != null && !period.clarificationQuestion().isBlank())
                        ? period.clarificationQuestion()
                        : "Bạn muốn lập thực đơn cho khoảng ngày nào (ví dụ 7 ngày từ ngày mai hoặc từ dd/MM đến dd/MM)?";
                String rc = period.clarificationReason() != null ? period.clarificationReason() : "MISSING_OR_UNRESOLVED_PERIOD";
                return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, WorkflowRoute.NUTRITION_MEAL_PLAN,
                        ResolutionMethod.CLARIFICATION, WorkflowCapabilityStatus.NEEDS_USER_DATA, period,
                        null, null, null, rc, q, q, t0);
            }
            if (!nutritionMealPlanEnabled) {
                return codeDecision(WorkflowRoute.NUTRITION_MEAL_PLAN, null, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.FEATURE_DISABLED, period, null, null, null,
                        "WF_FEATURE_DISABLED", "Tính năng gợi ý thực đơn theo ngày hiện đang tắt.", null, t0);
            }
            return codeDecision(WorkflowRoute.NUTRITION_MEAL_PLAN, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED, period, null, null, null,
                    "NONE", "Route đề xuất thực đơn theo khoảng ngày (WF-26).", null, t0);
        }

        // 5. Scheduling / Plan patch or range creation (reuses WF-06 AgentDateResolver, 0 LLM calls)
        if (schedulingIntent || createPlan || requestMeals) {
            AgentResolvedPeriod period = createPlan || requestMeals ? proposalPeriod(msg, timeContext) : dateResolver.resolve(msg, timeContext);
            boolean isPatch = !createPlan && !requestMeals && dayPatchIntent(msg);
            boolean isCreate = createPlan || requestMeals;
            WorkflowRoute targetRoute = isPatch
                    ? WorkflowRoute.PLAN_DAY_PATCH
                    : (isCreate ? WorkflowRoute.PLAN_RANGE_CREATE : WorkflowRoute.KNOWLEDGE_QUERY);
            if (period.status() == AgentResolvedPeriod.Status.NEEDS_CLARIFICATION
                    || period.status() == AgentResolvedPeriod.Status.INVALID) {
                return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, targetRoute, ResolutionMethod.CLARIFICATION,
                        WorkflowCapabilityStatus.NEEDS_USER_DATA, period, null, null, null,
                        period.clarificationReason() != null ? period.clarificationReason() : "CLARIFICATION_REQUIRED",
                        period.clarificationQuestion(), period.clarificationQuestion(), t0);
            }
            if (period.status() == AgentResolvedPeriod.Status.NO_DATE_EXPRESSION
                    && (targetRoute == WorkflowRoute.PLAN_DAY_PATCH || targetRoute == WorkflowRoute.PLAN_RANGE_CREATE)) {
                String q = targetRoute == WorkflowRoute.PLAN_DAY_PATCH
                        ? "Bạn muốn tập bài này vào ngày nào?"
                        : "Bạn muốn bắt đầu giáo án từ ngày nào và trong bao nhiêu ngày?";
                return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, targetRoute, ResolutionMethod.CLARIFICATION,
                        WorkflowCapabilityStatus.NEEDS_USER_DATA, period, null, null, null,
                        "MISSING_TARGET_DATE", q, q, t0);
            }
            if (targetRoute == WorkflowRoute.KNOWLEDGE_QUERY) {
                return codeDecision(WorkflowRoute.KNOWLEDGE_QUERY, null, ResolutionMethod.CODE,
                        WorkflowCapabilityStatus.SUPPORTED, period, null, null, null,
                        "NONE", "Route đọc lịch/thông tin với khoảng ngày đã xác định bằng code.", null, t0);
            }
            String reason = targetRoute == WorkflowRoute.PLAN_RANGE_CREATE
                    ? "WF_GENERATOR_NOT_IMPLEMENTED"
                    : "WF_PLAN_PATCH_NOT_IMPLEMENTED";
            String detail = targetRoute == WorkflowRoute.PLAN_RANGE_CREATE
                    ? "Khoảng thời gian đã được xác định bằng code, nhưng bộ sinh giáo án tự động chưa được mở (thuộc WF-21)."
                    : "Ngày đích đã được xác định bằng code, nhưng bộ ghép/sửa bài vào giáo án chưa được mở (thuộc WF-11/WF-12).";
            return codeDecision(targetRoute, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.NOT_IMPLEMENTED, period, null, null, null,
                    reason, detail, null, t0);
        }

        // 6. Knowledge / domain read queries (including questions mentioning days/durations)
        if (KNOWLEDGE_OR_READ_PATTERN.matcher(msg).find()) {
            return codeDecision(WorkflowRoute.KNOWLEDGE_QUERY, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED, AgentResolvedPeriod.noDateExpression(),
                    null, null, null, "NONE", "Route hỏi đáp kiến thức/dữ liệu đọc.", null, t0);
        }

        // 7. Ambiguous / UNKNOWN -> controlled LLM fallback ONLY if budget permits and classifier exists
        return routeWithControlledFallback(msg, false, budget, t0);
    }

    private WorkflowRoutingDecision routeDraftCommand(
            String msg,
            Supplier<List<UUID>> openDraftIdsSupplier,
            long startedNanos
    ) {
        DecisionAction action = DRAFT_CANCEL_PATTERN.matcher(msg).find()
                ? DecisionAction.CANCEL
                : (DRAFT_REJECT_PATTERN.matcher(msg).find() ? DecisionAction.REJECT : DecisionAction.ACCEPT);

        UUID explicitDraftId = null;
        Matcher uuidMatcher = UUID_PATTERN.matcher(msg);
        if (uuidMatcher.find()) {
            try {
                explicitDraftId = UUID.fromString(uuidMatcher.group(1));
            } catch (IllegalArgumentException ignored) {
                explicitDraftId = null;
            }
        }
        Integer explicitRev = null;
        Matcher revMatcher = REVISION_PATTERN.matcher(msg);
        if (revMatcher.find()) {
            explicitRev = Integer.parseInt(revMatcher.group(1));
        }

        if (explicitDraftId == null || explicitRev == null) {
            List<UUID> openDrafts = openDraftIdsSupplier != null ? openDraftIdsSupplier.get() : List.of();
            String clarifyMsg = openDrafts.size() > 1
                    ? "Hiện có nhiều bản nháp đang mở trong hội thoại; vui lòng chọn đúng bản nháp và bấm nút Xác nhận/Hủy trên giao diện."
                    : "Vui lòng chọn rõ bản nháp (draftId và revision) hoặc bấm nút Xác nhận/Hủy trên giao diện.";
            return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, WorkflowRoute.DRAFT_COMMAND,
                    ResolutionMethod.CLARIFICATION, WorkflowCapabilityStatus.NEEDS_USER_DATA, null,
                    action, null, null,
                    "WF_AMBIGUOUS_CONFIRMATION", clarifyMsg, clarifyMsg, startedNanos);
        }

        if (action == DecisionAction.ACCEPT) {
            return codeDecision(WorkflowRoute.DRAFT_COMMAND, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.NOT_IMPLEMENTED, null,
                    action, explicitDraftId, explicitRev,
                    "WF_DOMAIN_HANDLER_NOT_IMPLEMENTED",
                    "Xác nhận ACCEPT chưa có domain handler thật trong phiên bản này (thuộc WF-14/WF-18).",
                    null, startedNanos);
        }

        return codeDecision(WorkflowRoute.DRAFT_COMMAND, null, ResolutionMethod.CODE,
                WorkflowCapabilityStatus.SUPPORTED, null,
                action, explicitDraftId, explicitRev,
                "NONE", "Lệnh hủy/từ chối draft đã gắn đúng draftId và revision.", null, startedNanos);
    }

    private WorkflowRoutingDecision routeWithControlledFallback(
            String msg,
            boolean hasAttachedMedia,
            WorkflowOperationBudget budget,
            long startedNanos
    ) {
        WorkflowIntentFallbackClassifier classifier = fallbackClassifierProvider != null
                ? fallbackClassifierProvider.getIfAvailable()
                : null;
        if (classifier == null) {
            return codeDecision(WorkflowRoute.KNOWLEDGE_QUERY, null, ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED, AgentResolvedPeriod.noDateExpression(),
                    null, null, null,
                    "NONE",
                    "Chuyển luồng hỏi đáp/agent mặc định vì không khớp lệnh workflow đặc thù.",
                    null,
                    startedNanos);
        }
        if (budget == null || !budget.hasBudgetForModelCall(false)) {
            WorkflowStepMetric exhaustedStep = WorkflowStepMetric.codeStep(
                    budget != null ? budget.steps().size() + 1 : 1,
                    WorkflowRoute.NEEDS_CLARIFICATION, ResolutionMethod.CLARIFICATION,
                    elapsedMs(startedNanos), "STOPPED", "WF_BUDGET_EXCEEDED");
            if (budget != null) {
                budget.addStep(exhaustedStep);
            }
            return new WorkflowRoutingDecision(
                    WorkflowRoute.NEEDS_CLARIFICATION, null, ResolutionMethod.CLARIFICATION,
                    WorkflowCapabilityStatus.NEEDS_USER_DATA, AgentResolvedPeriod.noDateExpression(),
                    null, null, null,
                    "WF_BUDGET_EXCEEDED",
                    "Đã vượt giới hạn gọi model hoặc thời gian xử lý cho lượt này.",
                    "Hệ thống đã chạm giới hạn xử lý cho lượt này; vui lòng thử lại với yêu cầu cụ thể hơn.",
                    exhaustedStep
            );
        }

        long callStart = System.nanoTime();
        FallbackClassification raw;
        try {
            long remaining=budget.remainingDeadlineMs();
            var executor=java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
            try {
                var call=executor.submit(() -> classifier.classify(msg, hasAttachedMedia, remaining));
                try {
                    raw=call.get(remaining,java.util.concurrent.TimeUnit.MILLISECONDS);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(interrupted);
                } catch (java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException failure) {
                    call.cancel(true);
                    throw new IllegalStateException(failure);
                }
            } finally { executor.shutdownNow(); }
        } catch (RuntimeException ex) {
            boolean exhausted=ex.getCause() instanceof java.util.concurrent.TimeoutException
                    || budget.remainingDeadlineMs()<=0;
            WorkflowStepMetric errStep = new WorkflowStepMetric(
                    budget.steps().size() + 1, WorkflowStepType.LLM_ROUTER, WorkflowRoute.NEEDS_CLARIFICATION,
                    ResolutionMethod.LLM, 1, 0, 0, 0, 1, 0,
                    null, null, null, elapsedMs(callStart), null, "FAILED", exhausted?"WF_BUDGET_EXCEEDED":"PROVIDER_ERROR");
            budget.recordModelUsage(1, 0, 0, 0, 1, 0, null, null, null);
            budget.addStep(errStep);
            return new WorkflowRoutingDecision(
                    WorkflowRoute.NEEDS_CLARIFICATION, null, ResolutionMethod.LLM,
                    WorkflowCapabilityStatus.NEEDS_USER_DATA, AgentResolvedPeriod.noDateExpression(),
                    null, null, null,
                    exhausted?"WF_BUDGET_EXCEEDED":"WF_PROVIDER_ERROR",
                    "Không thể phân tích ý định lúc này; vui lòng nêu rõ yêu cầu.",
                    "Bạn vui lòng nêu rõ câu hỏi hoặc chọn tác vụ cụ thể.",
                    errStep
            );
        }

        int attempts = raw != null && raw.providerAttempts() > 0 ? raw.providerAttempts() : 1;
        int retries = raw != null ? Math.max(0, raw.retryCount()) : 0;
        Integer inTok = raw != null ? raw.inputTokens() : null;
        Integer outTok = raw != null ? raw.outputTokens() : null;
        Integer totTok = raw != null ? raw.totalTokens() : null;
        budget.recordModelUsage(1, 0, 0, 0, attempts, retries, inTok, outTok, totTok);

        // Strict schema & allowlist validation: reject disallowed routes, decision actions, or unauthorized tools
        WorkflowRoute parsedRoute = parseAllowedFallbackRoute(raw != null ? raw.intent() : null);
        boolean toolsAllowed = raw == null || raw.requestedTools() == null
                || raw.requestedTools().stream().allMatch(ALLOWED_TOOLS::contains);

        if (parsedRoute == null || budget.remainingDeadlineMs()<=0 || !toolsAllowed || (raw != null && raw.errorCode() != null)) {
            WorkflowStepMetric rejectedStep = new WorkflowStepMetric(
                    budget.steps().size() + 1, WorkflowStepType.LLM_ROUTER, WorkflowRoute.NEEDS_CLARIFICATION,
                    ResolutionMethod.LLM, 1, 0, 0, 0, attempts, retries,
                    inTok, outTok, totTok, elapsedMs(callStart), null,
                    "REJECTED_BY_VALIDATOR", "VALIDATION_FAILED");
            budget.addStep(rejectedStep);
            return new WorkflowRoutingDecision(
                    WorkflowRoute.NEEDS_CLARIFICATION, null, ResolutionMethod.LLM,
                    WorkflowCapabilityStatus.NEEDS_USER_DATA, AgentResolvedPeriod.noDateExpression(),
                    null, null, null,
                    "WF_VALIDATION_FAILED",
                    "Kết quả phân loại không hợp lệ theo schema/allowlist.",
                    "Bạn vui lòng diễn đạt rõ hơn nhu cầu của mình.",
                    rejectedStep
            );
        }

        WorkflowCapabilityStatus cap = switch (parsedRoute) {
            case KNOWLEDGE_QUERY -> WorkflowCapabilityStatus.SUPPORTED;
            case EXERCISE_IDENTIFY -> exerciseImageEnabled
                    ? WorkflowCapabilityStatus.NEEDS_USER_DATA
                    : WorkflowCapabilityStatus.FEATURE_DISABLED;
            case INBODY_EXTRACT, PLAN_DAY_PATCH, PLAN_RANGE_CREATE -> WorkflowCapabilityStatus.NOT_IMPLEMENTED;
            default -> WorkflowCapabilityStatus.NEEDS_USER_DATA;
        };
        String reason = switch (parsedRoute) {
            case KNOWLEDGE_QUERY -> "NONE";
            case EXERCISE_IDENTIFY -> exerciseImageEnabled ? "WF_VALIDATION_FAILED" : "WF_FEATURE_DISABLED";
            case PLAN_RANGE_CREATE -> "WF_GENERATOR_NOT_IMPLEMENTED";
            case PLAN_DAY_PATCH -> "WF_PLAN_PATCH_NOT_IMPLEMENTED";
            case INBODY_EXTRACT -> "WF_INBODY_OCR_NOT_IMPLEMENTED";
            default -> "CLARIFICATION_REQUIRED";
        };
        WorkflowStepMetric okStep = new WorkflowStepMetric(
                budget.steps().size() + 1, WorkflowStepType.LLM_ROUTER, parsedRoute,
                ResolutionMethod.LLM, 1, 0, 0, 0, attempts, retries,
                inTok, outTok, totTok, elapsedMs(callStart), null, "OK", reason);
        budget.addStep(okStep);
        return new WorkflowRoutingDecision(
                parsedRoute, null, ResolutionMethod.LLM, cap, AgentResolvedPeriod.noDateExpression(),
                null, null, null, reason,
                cap == WorkflowCapabilityStatus.SUPPORTED ? "Đã phân loại qua fallback." : "Yêu cầu cần làm rõ hoặc thuộc tính năng chưa mở.",
                parsedRoute == WorkflowRoute.NEEDS_CLARIFICATION || parsedRoute == WorkflowRoute.UNKNOWN
                        ? "Bạn muốn hỏi kiến thức tập luyện, nhận diện bài tập từ ảnh hay lập giáo án?"
                        : null,
                okStep
        );
    }

    private static WorkflowRoute classifySchedulingRoute(String msg) {
        if (PLAN_DAY_PATCH_PATTERN.matcher(msg).find()) {
            return WorkflowRoute.PLAN_DAY_PATCH;
        }
        return WorkflowRoute.PLAN_RANGE_CREATE;
    }

    private static WorkflowRoute parseAllowedFallbackRoute(String rawIntent) {
        if (rawIntent == null || rawIntent.isBlank()) {
            return null;
        }
        try {
            WorkflowRoute parsed = WorkflowRoute.valueOf(rawIntent.trim().toUpperCase(Locale.ROOT));
            return ALLOWED_FALLBACK_ROUTES.contains(parsed) ? parsed : null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    static WorkflowRoutingDecision resumePlan(PendingPlan plan, AgentTimeContext clock) {
        long started=System.nanoTime();
        if (plan.waitingFor()!=null) {
            return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION, WorkflowRoute.PLAN_RANGE_CREATE,
                    ResolutionMethod.CLARIFICATION,WorkflowCapabilityStatus.NEEDS_USER_DATA,
                    AgentResolvedPeriod.noDateExpression(),null,null,null,"MISSING_TARGET_DATE",
                    plan.waitingFor(),plan.waitingFor(),started);
        }
        var period=new PlanTime(plan.duration(),null,plan.start(),plan.slots(),null).resolve(clock,null);
        if (period.status()!=AgentResolvedPeriod.Status.RESOLVED)
            return codeDecision(WorkflowRoute.NEEDS_CLARIFICATION,WorkflowRoute.PLAN_RANGE_CREATE,
                    ResolutionMethod.CLARIFICATION,WorkflowCapabilityStatus.NEEDS_USER_DATA,period,
                    null,null,null,"MISSING_TARGET_DATE","Hãy xác nhận lại khoảng ngày.","Hãy xác nhận lại khoảng ngày.",started);
        if ("MEALS".equals(plan.content()))
            return codeDecision(WorkflowRoute.NUTRITION_MEAL_PLAN,null,ResolutionMethod.CODE,
                    WorkflowCapabilityStatus.SUPPORTED,period,null,null,null,"NONE","Chuẩn bị thực đơn.",null,started);
        return codeDecision(WorkflowRoute.PLAN_RANGE_CREATE,null,ResolutionMethod.CODE,
                WorkflowCapabilityStatus.NOT_IMPLEMENTED,period,null,null,null,
                "WF_CONTEXT_NEEDS_INPUT","Đang chuẩn bị giáo án.",null,started);
    }

    private static WorkflowRoutingDecision codeDecision(
            WorkflowRoute route,
            WorkflowRoute secondaryRoute,
            ResolutionMethod method,
            WorkflowCapabilityStatus capability,
            AgentResolvedPeriod period,
            DecisionAction draftAction,
            UUID draftId,
            Integer revision,
            String reasonCode,
            String message,
            String clarifyQuestion,
            long startedNanos
    ) {
        WorkflowStepMetric step = WorkflowStepMetric.codeStep(
                1, route, method, elapsedMs(startedNanos), "OK", reasonCode);
        return new WorkflowRoutingDecision(
                route, secondaryRoute, method, capability, period,
                draftAction, draftId, revision, reasonCode, message, clarifyQuestion, step);
    }

    private static long elapsedMs(long startedNanos) {
        return Math.max(0L, (System.nanoTime() - startedNanos) / 1_000_000L);
    }
}
