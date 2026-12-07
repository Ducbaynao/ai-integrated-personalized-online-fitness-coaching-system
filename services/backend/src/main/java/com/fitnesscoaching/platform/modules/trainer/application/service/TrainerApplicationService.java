package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import com.fitnesscoaching.platform.common.exception.InvalidLifecycleTransitionException;
import com.fitnesscoaching.platform.common.exception.TrainerApplicationAlreadyActiveException;
import com.fitnesscoaching.platform.common.exception.TrainerApplicationNotFoundException;
import com.fitnesscoaching.platform.common.exception.TrainerCapabilityUnavailableException;
import com.fitnesscoaching.platform.common.exception.TrainerDocumentNotFoundException;
import com.fitnesscoaching.platform.common.exception.TrainerProfileNotFoundException;
import com.fitnesscoaching.platform.common.exception.UserNotFoundException;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.MediaQueryPort;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.DownloadOwnTrainerVerificationDocumentUseCase;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.GetCurrentTrainerApplicationUseCase;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.SubmitTrainerApplicationCommand;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.SubmitTrainerApplicationUseCase;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerApplicationPort;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerCertificatePort;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerProfilePort;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerProfile;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
@Transactional
public class TrainerApplicationService implements
        SubmitTrainerApplicationUseCase,
        GetCurrentTrainerApplicationUseCase,
        com.fitnesscoaching.platform.modules.trainer.application.port.in.UploadTrainerVerificationDocumentUseCase,
        DownloadOwnTrainerVerificationDocumentUseCase {

    private static final Logger log = LoggerFactory.getLogger(TrainerApplicationService.class);
    public static final int MAX_DOCUMENTS_PER_APPLICATION = 5;
    private static final int MAX_AGE_YEARS = 120;
    private static final BigDecimal MAX_EXPERIENCE_YEARS = BigDecimal.valueOf(70);
    private static final Set<String> VALID_GENDERS = Set.of(
            "MALE", "FEMALE", "NON_BINARY", "OTHER", "PREFER_NOT_TO_SAY"
    );
    private static final Set<String> VALID_DOCUMENT_TYPES = Set.of(
            "VERIFICATION_DOCUMENT", "ID_CARD_FRONT", "ID_CARD_BACK", "FACE_CAPTURE"
    );
    private static final Set<String> IDENTITY_IMAGE_DOCUMENT_TYPES = Set.of(
            "ID_CARD_FRONT", "ID_CARD_BACK", "FACE_CAPTURE"
    );
    private static final Set<String> IMAGE_CONTENT_TYPES = Set.of("image/jpeg", "image/png");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^\\S+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern PHONE_CHAR_PATTERN = Pattern.compile("^[+\\d\\s().-]+$");

    private final TrainerProfilePort trainerProfilePort;
    private final TrainerApplicationPort trainerApplicationPort;
    private final TrainerCertificatePort trainerCertificatePort;
    private final MediaQueryPort mediaQueryPort;
    private final UserAccountStatusQuery userAccountStatusQuery;
    private final UserRoleQuery userRoleQuery;
    private final AuditService auditService;
    private final TrainerDocumentStorageService documentStorageService;
    private final Clock clock;

    public TrainerApplicationService(
            TrainerProfilePort trainerProfilePort,
            TrainerApplicationPort trainerApplicationPort,
            TrainerCertificatePort trainerCertificatePort,
            MediaQueryPort mediaQueryPort,
            UserAccountStatusQuery userAccountStatusQuery,
            UserRoleQuery userRoleQuery,
            AuditService auditService,
            TrainerDocumentStorageService documentStorageService,
            Clock clock
    ) {
        this.trainerProfilePort = trainerProfilePort;
        this.trainerApplicationPort = trainerApplicationPort;
        this.trainerCertificatePort = trainerCertificatePort;
        this.mediaQueryPort = mediaQueryPort;
        this.userAccountStatusQuery = userAccountStatusQuery;
        this.userRoleQuery = userRoleQuery;
        this.auditService = auditService;
        this.documentStorageService = documentStorageService;
        this.clock = clock;
    }

    @Override
    public TrainerApplication submitApplication(SubmitTrainerApplicationCommand command) {
        NormalizedSubmission normalized = validateAndNormalizeCommand(command);

        UUID trainerId = command.trainerId();
        verifyActiveAccount(trainerId);

        if (!userRoleQuery.hasActiveRole(trainerId, "TRAINER")) {
            throw new TrainerCapabilityUnavailableException("Trainer capability is not active for user: " + trainerId);
        }

        TrainerProfile profile = trainerProfilePort.findByUserId(trainerId)
                .orElseThrow(() -> new TrainerProfileNotFoundException("Trainer profile not found for user: " + trainerId));

        if (!profile.isActive()) {
            throw new TrainerCapabilityUnavailableException("Trainer profile is inactive for user: " + trainerId);
        }

        if (normalized.submissionKey() != null) {
            var existingByKey = trainerApplicationPort.findByTrainerIdAndSubmissionKey(trainerId, normalized.submissionKey());
            if (existingByKey.isPresent()) {
                return existingByKey.get();
            }
        }

        if (trainerApplicationPort.hasActiveApplication(trainerId)
                || profile.verificationStatus() == TrainerVerificationStatus.PENDING) {
            throw new TrainerApplicationAlreadyActiveException("An active verification application already exists for this trainer.");
        }

        if (profile.verificationStatus() != TrainerVerificationStatus.NOT_SUBMITTED
                && profile.verificationStatus() != TrainerVerificationStatus.REJECTED) {
            throw new InvalidLifecycleTransitionException(
                    "Cannot submit application when trainer profile verification status is " + profile.verificationStatus());
        }

        if (!command.certificateIds().isEmpty()) {
            boolean validCerts = trainerCertificatePort.allCertificatesExistAndBelongToTrainer(command.certificateIds(), trainerId);
            if (!validCerts) {
                throw new ApplicationValidationException(
                        "One or more certificates do not exist or do not belong to the trainer",
                        List.of(new FieldErrorDto("certificateIds", "INVALID_CERTIFICATE", "One or more certificates do not exist or do not belong to the trainer"))
                );
            }
        }

        if (!command.documentMediaIds().isEmpty()) {
            boolean validDocs = mediaQueryPort.allMediaExistOwnedAndClean(command.documentMediaIds(), trainerId);
            if (!validDocs) {
                throw new ApplicationValidationException(
                        "One or more document media files do not exist or are not authorized",
                        List.of(new FieldErrorDto("documentMediaIds", "INVALID_MEDIA", "One or more document media files do not exist or are not authorized"))
                );
            }
        }

        if (normalized.structured()) {
            validateIdentityMediaBundle(
                    trainerId,
                    command.idCardFrontMediaId(),
                    command.idCardBackMediaId(),
                    command.faceCaptureMediaId(),
                    normalized.collectionSessionId()
            );
        }

        Instant now = Instant.now(clock);
        UUID applicationId = UUID.randomUUID();

        List<UUID> legacyDocMediaIds = normalized.structured()
                ? command.documentMediaIds().stream()
                        .filter(id -> !id.equals(command.idCardFrontMediaId())
                                && !id.equals(command.idCardBackMediaId())
                                && !id.equals(command.faceCaptureMediaId()))
                        .toList()
                : command.documentMediaIds();

        TrainerApplication application = new TrainerApplication(
                applicationId,
                trainerId,
                TrainerVerificationStatus.PENDING,
                now,
                null,
                null,
                null,
                null,
                normalized.applicantNote(),
                normalized.fullName(),
                normalized.dateOfBirth(),
                normalized.gender(),
                normalized.contactEmail(),
                normalized.contactPhone(),
                normalized.yearsExperience(),
                normalized.specialties(),
                normalized.bio(),
                normalized.achievements(),
                normalized.certificateTitle(),
                normalized.submissionKey(),
                command.certificateIds(),
                legacyDocMediaIds,
                List.of(),
                now,
                now
        );

        TrainerApplication saved;
        try {
            saved = trainerApplicationPort.save(application);
            if (normalized.structured()) {
                trainerApplicationPort.saveIdentityVerificationDocuments(
                        applicationId,
                        command.idCardFrontMediaId(),
                        command.idCardBackMediaId(),
                        command.faceCaptureMediaId(),
                        now
                );
                saved = trainerApplicationPort.findById(applicationId).orElse(saved);
            }
        } catch (DataIntegrityViolationException dupEx) {
            if (normalized.submissionKey() != null) {
                var replay = trainerApplicationPort.findByTrainerIdAndSubmissionKey(trainerId, normalized.submissionKey());
                if (replay.isPresent()) {
                    return replay.get();
                }
            }
            throw new TrainerApplicationAlreadyActiveException("An active verification application already exists for this trainer.");
        }

        trainerProfilePort.updateVerificationStatus(trainerId, TrainerVerificationStatus.PENDING, now);

        String metadataJson = String.format(
                "{\"certificateCount\":%d,\"documentCount\":%d,\"structuredSnapshot\":%s,\"collectionSessionIdPresent\":%s}",
                command.certificateIds().size(),
                command.documentMediaIds().size(),
                normalized.structured(),
                normalized.collectionSessionId() != null
        );
        auditService.recordAudit(AuditRecord.builder()
                .actorUserId(trainerId)
                .actorRole("TRAINER")
                .action("TRAINER_APPLICATION_SUBMITTED")
                .targetType("TRAINER_APPLICATION")
                .targetId(applicationId)
                .requestId(RequestIdHolder.getAsUuid())
                .occurredAt(now)
                .metadataJson(metadataJson)
                .build());

        return saved;
    }

    @Override
    @Transactional(readOnly = true)
    public TrainerApplication getCurrentApplication(UUID trainerId) {
        if (trainerId == null) {
            throw new ApplicationValidationException("Trainer ID cannot be null");
        }
        verifyActiveAccount(trainerId);

        if (!userRoleQuery.hasActiveRole(trainerId, "TRAINER")) {
            throw new TrainerCapabilityUnavailableException("Trainer capability is not active for user: " + trainerId);
        }

        TrainerProfile profile = trainerProfilePort.findByUserId(trainerId)
                .orElseThrow(() -> new TrainerProfileNotFoundException("Trainer profile not found for user: " + trainerId));

        if (!profile.isActive()) {
            throw new TrainerCapabilityUnavailableException("Trainer profile is inactive for user: " + trainerId);
        }

        return trainerApplicationPort.findCurrentByTrainerId(trainerId)
                .orElseThrow(() -> new TrainerApplicationNotFoundException("No trainer application found for user: " + trainerId));
    }

    @Override
    public com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentInfo uploadDocument(
            UUID trainerId,
            String filename,
            String declaredContentType,
            byte[] bytes,
            String rawDocumentType,
            String rawCollectionSessionId
    ) {
        if (trainerId == null) {
            throw new ApplicationValidationException("Trainer ID cannot be null");
        }
        verifyActiveAccount(trainerId);

        if (!userRoleQuery.hasActiveRole(trainerId, "TRAINER")) {
            throw new TrainerCapabilityUnavailableException("Trainer capability is not active for user: " + trainerId);
        }

        String documentType = rawDocumentType != null && !rawDocumentType.isBlank()
                ? rawDocumentType.trim().toUpperCase(Locale.ROOT)
                : "VERIFICATION_DOCUMENT";
        if (!VALID_DOCUMENT_TYPES.contains(documentType)) {
            throw new ApplicationValidationException(
                    "Unsupported document type: " + documentType,
                    List.of(new FieldErrorDto("documentType", "INVALID_ENUM", "Document type must be VERIFICATION_DOCUMENT, ID_CARD_FRONT, ID_CARD_BACK, or FACE_CAPTURE"))
            );
        }

        String collectionSessionId = trimToNull(rawCollectionSessionId);
        if (collectionSessionId != null && collectionSessionId.length() > 64) {
            throw new ApplicationValidationException(
                    "Collection session ID cannot exceed 64 characters",
                    List.of(new FieldErrorDto("collectionSessionId", "MAX_LENGTH", "Collection session ID cannot exceed 64 characters"))
            );
        }

        String validatedType = documentStorageService.validateAndDetectContentType(bytes, declaredContentType, filename);
        TrainerDocumentStorageService.ImageDimensions imageDimensions = null;
        if (IDENTITY_IMAGE_DOCUMENT_TYPES.contains(documentType)) {
            if (!IMAGE_CONTENT_TYPES.contains(validatedType)) {
                throw new ApplicationValidationException(
                        "Identity verification documents must be JPG or PNG images",
                        List.of(new FieldErrorDto("file", "INVALID_CONTENT_TYPE", "Identity verification documents must be JPG or PNG images"))
                );
            }
            imageDimensions = documentStorageService.validateAndReadIdentityImageDimensions(bytes);
        }
        String scanStatus = documentStorageService.scanAndVerifyClean(bytes);

        UUID mediaId = UUID.randomUUID();
        String objectKey = "verification-docs/" + trainerId + "/" + mediaId + "/" + filename;
        documentStorageService.storeFile(objectKey, bytes, validatedType);
        String checksum = documentStorageService.computeSha256(bytes);
        Instant now = Instant.now(clock);

        try {
            trainerApplicationPort.saveMediaFile(
                    mediaId,
                    trainerId,
                    "verification-docs",
                    objectKey,
                    filename,
                    validatedType,
                    bytes.length,
                    checksum,
                    scanStatus,
                    now
            );
            if (imageDimensions != null) {
                trainerApplicationPort.saveIdentityUploadSession(
                        mediaId,
                        trainerId,
                        documentType,
                        collectionSessionId != null ? collectionSessionId : "DEFAULT",
                        imageDimensions.width(),
                        imageDimensions.height(),
                        now
                );
            }
        } catch (Exception dbEx) {
            log.error("Failed to persist media metadata for mediaId {}, cleaning up orphaned S3 object {}: {}",
                    mediaId, objectKey, dbEx.getMessage());
            try {
                documentStorageService.deleteFile(objectKey);
            } catch (Exception cleanupEx) {
                log.warn("Failed to delete orphaned S3 object {}: {}", objectKey, cleanupEx.getMessage());
            }
            throw dbEx;
        }

        return new com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentInfo(
                mediaId,
                filename,
                validatedType,
                bytes.length,
                scanStatus,
                documentType,
                now
        );
    }

    @Override
    public TrainerVerificationDocumentContent downloadOwnDocument(UUID trainerId, UUID mediaId) {
        if (trainerId == null || mediaId == null) {
            throw new ApplicationValidationException("Trainer ID and Media ID cannot be null");
        }
        verifyActiveAccount(trainerId);
        if (!userRoleQuery.hasActiveRole(trainerId, "TRAINER")) {
            throw new TrainerCapabilityUnavailableException("Trainer capability is not active for user: " + trainerId);
        }

        TrainerVerificationDocumentContent doc = trainerApplicationPort.findOwnDocumentContent(trainerId, mediaId)
                .orElseThrow(() -> new TrainerDocumentNotFoundException("Verification document not found: " + mediaId));
        if (!"CLEAN".equals(doc.scanStatus())) {
            throw new ApplicationValidationException("Media file is not clean: " + doc.scanStatus());
        }
        byte[] bytes = documentStorageService.loadFile("verification-docs/" + trainerId + "/" + mediaId + "/" + doc.originalFilename());

        auditService.recordAudit(AuditRecord.builder()
                .actorUserId(trainerId)
                .actorRole("TRAINER")
                .action("TRAINER_OWN_DOCUMENT_ACCESSED")
                .targetType("TRAINER_VERIFICATION_DOCUMENT")
                .targetId(mediaId)
                .requestId(RequestIdHolder.getAsUuid())
                .occurredAt(Instant.now(clock))
                .metadataJson(String.format("{\"mediaId\":\"%s\"}", mediaId))
                .build());

        return new TrainerVerificationDocumentContent(
                doc.id(),
                doc.originalFilename(),
                doc.contentType(),
                doc.sizeBytes(),
                doc.scanStatus(),
                bytes
        );
    }

    private void validateIdentityMediaBundle(
            UUID trainerId,
            UUID frontId,
            UUID backId,
            UUID faceId,
            String collectionSessionId
    ) {
        List<FieldErrorDto> missing = new ArrayList<>();
        if (frontId == null) {
            missing.add(new FieldErrorDto("idCardFrontMediaId", "NOT_NULL", "ID card front image is required"));
        }
        if (backId == null) {
            missing.add(new FieldErrorDto("idCardBackMediaId", "NOT_NULL", "ID card back image is required"));
        }
        if (faceId == null) {
            missing.add(new FieldErrorDto("faceCaptureMediaId", "NOT_NULL", "Live face capture image is required"));
        }
        if (!missing.isEmpty()) {
            throw new ApplicationValidationException(missing.get(0).message(), missing);
        }

        if (frontId.equals(backId) || frontId.equals(faceId) || backId.equals(faceId)) {
            throw new ApplicationValidationException(
                    "ID card front, ID card back, and face capture must be distinct media files",
                    List.of(new FieldErrorDto("faceCaptureMediaId", "DUPLICATE_IDENTITY_MEDIA", "ID card front, ID card back, and face capture must be distinct files"))
            );
        }

        List<UUID> ids = List.of(frontId, backId, faceId);
        List<TrainerApplicationPort.OwnedVerificationMediaMetadata> records =
                trainerApplicationPort.findOwnedVerificationMediaMetadata(trainerId, ids);
        if (records.size() != 3) {
            throw new ApplicationValidationException(
                    "One or more identity verification images do not exist or are not authorized",
                    List.of(new FieldErrorDto("idCardFrontMediaId", "INVALID_MEDIA", "One or more identity verification images do not exist or are not authorized"))
            );
        }

        Set<String> distinctHashes = new HashSet<>();
        for (TrainerApplicationPort.OwnedVerificationMediaMetadata rec : records) {
            if (!"CLEAN".equals(rec.scanStatus())) {
                throw new ApplicationValidationException(
                        "Identity verification image failed security scan",
                        List.of(new FieldErrorDto("idCardFrontMediaId", "UNSAFE_MEDIA", "Identity verification image has not passed security scan"))
                );
            }
            if (!IMAGE_CONTENT_TYPES.contains(rec.contentType())) {
                throw new ApplicationValidationException(
                        "Identity verification images must be JPG or PNG",
                        List.of(new FieldErrorDto("idCardFrontMediaId", "INVALID_CONTENT_TYPE", "Identity verification images must be JPG or PNG"))
                );
            }
            if (rec.checksumSha256() != null && !distinctHashes.add(rec.checksumSha256())) {
                throw new ApplicationValidationException(
                        "ID card front, back, and face capture cannot use identical image bytes",
                        List.of(new FieldErrorDto("faceCaptureMediaId", "DUPLICATE_IMAGE_CONTENT", "ID card front, back, and face capture must be distinct photos"))
                );
            }
        }

        List<TrainerApplicationPort.IdentityUploadSessionRecord> sessions =
                trainerApplicationPort.findIdentityUploadSessions(trainerId, ids);
        if (collectionSessionId != null) {
            if (sessions.size() != 3) {
                throw new ApplicationValidationException(
                        "Identity images do not belong to an active collection session",
                        List.of(new FieldErrorDto("faceCaptureMediaId", "INVALID_COLLECTION_SESSION", "Identity images must be uploaded within the current collection session"))
                );
            }
            var byMedia = sessions.stream()
                    .collect(java.util.stream.Collectors.toMap(TrainerApplicationPort.IdentityUploadSessionRecord::mediaId, s -> s));
            verifyUploadSessionSlot(byMedia.get(frontId), "ID_CARD_FRONT", "idCardFrontMediaId", collectionSessionId);
            verifyUploadSessionSlot(byMedia.get(backId), "ID_CARD_BACK", "idCardBackMediaId", collectionSessionId);
            verifyUploadSessionSlot(byMedia.get(faceId), "FACE_CAPTURE", "faceCaptureMediaId", collectionSessionId);
        }
    }

    private void verifyUploadSessionSlot(
            TrainerApplicationPort.IdentityUploadSessionRecord record,
            String expectedType,
            String fieldName,
            String expectedSessionId
    ) {
        if (record == null || !expectedType.equals(record.documentType())
                || !expectedSessionId.equals(record.collectionSessionId())) {
            throw new ApplicationValidationException(
                    "Uploaded image does not match the required identity step or collection session",
                    List.of(new FieldErrorDto(fieldName, "INVALID_COLLECTION_SESSION",
                            "Uploaded image does not match " + expectedType + " for this collection session"))
            );
        }
    }

    private void verifyActiveAccount(UUID userId) {
        AccountStatus status = userAccountStatusQuery.getAccountStatus(userId)
                .orElseThrow(() -> new UserNotFoundException("User not found: " + userId));

        if (status != AccountStatus.ACTIVE) {
            throw new AccountUnavailableException(
                    "Account is not in ACTIVE state (current status: " + status + "). Operation not permitted.");
        }
    }

    private NormalizedSubmission validateAndNormalizeCommand(SubmitTrainerApplicationCommand command) {
        if (command == null) {
            throw new ApplicationValidationException("Command cannot be null");
        }
        if (command.trainerId() == null) {
            throw new ApplicationValidationException("Trainer ID cannot be null");
        }
        if (command.applicantNote() != null && command.applicantNote().length() > 2000) {
            throw new ApplicationValidationException(
                    "Applicant note cannot exceed 2000 characters",
                    List.of(new FieldErrorDto("applicantNote", "MAX_LENGTH", "Applicant note cannot exceed 2000 characters"))
            );
        }
        if (hasDuplicates(command.certificateIds())) {
            throw new ApplicationValidationException(
                    "Duplicate certificate IDs are not allowed",
                    List.of(new FieldErrorDto("certificateIds", "DUPLICATE", "Duplicate certificate IDs are not allowed"))
            );
        }
        if (hasDuplicates(command.documentMediaIds())) {
            throw new ApplicationValidationException(
                    "Duplicate document media IDs are not allowed",
                    List.of(new FieldErrorDto("documentMediaIds", "DUPLICATE", "Duplicate document media IDs are not allowed"))
            );
        }
        if (command.documentMediaIds().size() > MAX_DOCUMENTS_PER_APPLICATION) {
            throw new ApplicationValidationException(
                    "At most " + MAX_DOCUMENTS_PER_APPLICATION + " verification documents may be attached",
                    List.of(new FieldErrorDto("documentMediaIds", "MAX_ITEMS", "Maximum " + MAX_DOCUMENTS_PER_APPLICATION + " verification documents allowed"))
            );
        }

        String applicantNote = trimToNull(command.applicantNote());
        String fullName = trimToNull(command.fullName());
        LocalDate dateOfBirth = command.dateOfBirth();
        String gender = trimToNull(command.gender());
        if (gender != null) {
            gender = gender.toUpperCase(Locale.ROOT);
        }
        String contactEmail = trimToNull(command.contactEmail());
        String contactPhone = trimToNull(command.contactPhone());
        BigDecimal yearsExperience = command.yearsExperience();
        String specialties = trimToNull(command.specialties());
        String bio = trimToNull(command.bio());
        String achievements = trimToNull(command.achievements());
        String certificateTitle = trimToNull(command.certificateTitle());
        String submissionKey = trimToNull(command.submissionKey());
        String collectionSessionId = trimToNull(command.collectionSessionId());

        boolean isStructured = fullName != null
                || dateOfBirth != null
                || gender != null
                || contactEmail != null
                || contactPhone != null
                || yearsExperience != null
                || specialties != null
                || bio != null
                || achievements != null
                || certificateTitle != null;

        List<FieldErrorDto> errors = new ArrayList<>();
        LocalDate today = LocalDate.now(clock);
        Integer computedAge = null;

        if (isStructured) {
            if (fullName == null) {
                errors.add(new FieldErrorDto("fullName", "NOT_BLANK", "Full name is required"));
            } else if (fullName.length() > 80) {
                errors.add(new FieldErrorDto("fullName", "MAX_LENGTH", "Full name cannot exceed 80 characters"));
            }

            if (dateOfBirth == null) {
                errors.add(new FieldErrorDto("dateOfBirth", "NOT_NULL", "Date of birth is required"));
            } else if (dateOfBirth.isAfter(today)) {
                errors.add(new FieldErrorDto("dateOfBirth", "INVALID_DATE", "Date of birth cannot be in the future"));
            } else {
                int age = Period.between(dateOfBirth, today).getYears();
                if (age < 0 || age > MAX_AGE_YEARS) {
                    errors.add(new FieldErrorDto("dateOfBirth", "INVALID_AGE", "Date of birth produces an out-of-range age"));
                } else {
                    computedAge = age;
                }
            }

            if (gender == null || !VALID_GENDERS.contains(gender)) {
                errors.add(new FieldErrorDto("gender", "INVALID_ENUM", "Gender must be one of MALE, FEMALE, NON_BINARY, OTHER, PREFER_NOT_TO_SAY"));
            }

            if (contactEmail == null) {
                errors.add(new FieldErrorDto("contactEmail", "NOT_BLANK", "Contact email is required"));
            } else if (contactEmail.length() > 160 || !EMAIL_PATTERN.matcher(contactEmail).matches()) {
                errors.add(new FieldErrorDto("contactEmail", "INVALID_EMAIL", "Contact email format is invalid"));
            }

            if (contactPhone == null) {
                errors.add(new FieldErrorDto("contactPhone", "NOT_BLANK", "Contact phone is required"));
            } else {
                String digitsOnly = contactPhone.replaceAll("\\D", "");
                if (contactPhone.length() > 32
                        || !PHONE_CHAR_PATTERN.matcher(contactPhone).matches()
                        || digitsOnly.length() < 8
                        || digitsOnly.length() > 15) {
                    errors.add(new FieldErrorDto("contactPhone", "INVALID_PHONE", "Contact phone must contain 8 to 15 digits"));
                }
            }

            if (yearsExperience == null) {
                errors.add(new FieldErrorDto("yearsExperience", "NOT_NULL", "Years of experience is required"));
            } else {
                if (yearsExperience.compareTo(BigDecimal.ZERO) < 0 || yearsExperience.compareTo(MAX_EXPERIENCE_YEARS) > 0) {
                    errors.add(new FieldErrorDto("yearsExperience", "RANGE", "Years of experience must be between 0 and 70"));
                } else if (computedAge != null && yearsExperience.compareTo(BigDecimal.valueOf(computedAge)) > 0) {
                    errors.add(new FieldErrorDto("yearsExperience", "EXCEEDS_AGE", "Years of experience cannot exceed applicant age"));
                }
                if (yearsExperience.scale() > 2) {
                    errors.add(new FieldErrorDto("yearsExperience", "PRECISION", "Years of experience supports at most 2 decimal places"));
                }
            }

            if (specialties != null && specialties.length() > 300) {
                errors.add(new FieldErrorDto("specialties", "MAX_LENGTH", "Specialties cannot exceed 300 characters"));
            }
            if (bio != null && bio.length() > 2000) {
                errors.add(new FieldErrorDto("bio", "MAX_LENGTH", "Bio cannot exceed 2000 characters"));
            }
            if (achievements != null && achievements.length() > 2000) {
                errors.add(new FieldErrorDto("achievements", "MAX_LENGTH", "Achievements cannot exceed 2000 characters"));
            }
            if (certificateTitle != null && certificateTitle.length() > 300) {
                errors.add(new FieldErrorDto("certificateTitle", "MAX_LENGTH", "Certificate title cannot exceed 300 characters"));
            }
        }

        if (submissionKey != null && submissionKey.length() > 64) {
            errors.add(new FieldErrorDto("submissionKey", "MAX_LENGTH", "Submission key cannot exceed 64 characters"));
        }
        if (collectionSessionId != null && collectionSessionId.length() > 64) {
            errors.add(new FieldErrorDto("collectionSessionId", "MAX_LENGTH", "Collection session ID cannot exceed 64 characters"));
        }

        if (!errors.isEmpty()) {
            throw new ApplicationValidationException(errors.get(0).message(), errors);
        }

        return new NormalizedSubmission(
                applicantNote,
                fullName,
                dateOfBirth,
                gender,
                contactEmail,
                contactPhone,
                yearsExperience,
                specialties,
                bio,
                achievements,
                certificateTitle,
                submissionKey,
                collectionSessionId,
                isStructured
        );
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private boolean hasDuplicates(List<UUID> list) {
        if (list == null || list.isEmpty()) {
            return false;
        }
        Set<UUID> set = new HashSet<>();
        for (UUID item : list) {
            if (!set.add(item)) {
                return true;
            }
        }
        return false;
    }

    private record NormalizedSubmission(
            String applicantNote,
            String fullName,
            LocalDate dateOfBirth,
            String gender,
            String contactEmail,
            String contactPhone,
            BigDecimal yearsExperience,
            String specialties,
            String bio,
            String achievements,
            String certificateTitle,
            String submissionKey,
            String collectionSessionId,
            boolean structured
    ) {}
}
