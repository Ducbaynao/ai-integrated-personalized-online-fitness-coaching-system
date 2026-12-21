package com.fitnesscoaching.platform.modules.trainer.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerApplicationPort;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentInfo;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Component
public class TrainerApplicationPersistenceAdapter implements TrainerApplicationPort {

    private static final String BASE_COLUMNS = """
            id, trainer_id, status, submitted_at, reviewed_at, reviewed_by,
            rejection_reason, review_notes, applicant_note,
            full_name, date_of_birth, gender, contact_email, contact_phone,
            years_experience, specialties, bio, achievements, certificate_title,
            submission_key, created_at, updated_at
            """;

    private final JdbcTemplate jdbcTemplate;
    private final NamedParameterJdbcTemplate namedParameterJdbcTemplate;

    @Override
    public List<com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplicationHistory> findStatusHistory(UUID applicationId) {
        return jdbcTemplate.query("""
                SELECT id, from_status, to_status, changed_by, reason, changed_at
                FROM fitness.trainer_application_status_history
                WHERE trainer_application_id = ?
                ORDER BY changed_at ASC, id ASC
                """, (rs, row) -> new com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplicationHistory(
                rs.getObject("id", UUID.class),
                rs.getString("from_status") == null ? null : TrainerVerificationStatus.valueOf(rs.getString("from_status")),
                TrainerVerificationStatus.valueOf(rs.getString("to_status")),
                rs.getObject("changed_by", UUID.class), rs.getString("reason"), rs.getTimestamp("changed_at").toInstant()), applicationId);
    }

    private final RowMapper<TrainerApplication> applicationRowMapper = (rs, rowNum) -> {
        UUID id = (UUID) rs.getObject("id");
        UUID trainerId = (UUID) rs.getObject("trainer_id");
        String statusStr = rs.getString("status");
        TrainerVerificationStatus status = statusStr != null
                ? TrainerVerificationStatus.valueOf(statusStr)
                : TrainerVerificationStatus.PENDING;

        Timestamp submittedTs = rs.getTimestamp("submitted_at");
        Instant submittedAt = submittedTs != null ? submittedTs.toInstant() : null;

        Timestamp reviewedTs = rs.getTimestamp("reviewed_at");
        Instant reviewedAt = reviewedTs != null ? reviewedTs.toInstant() : null;

        UUID reviewedBy = (UUID) rs.getObject("reviewed_by");
        String rejectionReason = rs.getString("rejection_reason");
        String reviewNotes = rs.getString("review_notes");
        String applicantNote = rs.getString("applicant_note");

        String fullName = rs.getString("full_name");
        Date dobSql = rs.getDate("date_of_birth");
        LocalDate dateOfBirth = dobSql != null ? dobSql.toLocalDate() : null;
        String gender = rs.getString("gender");
        String contactEmail = rs.getString("contact_email");
        String contactPhone = rs.getString("contact_phone");
        BigDecimal yearsExperience = rs.getBigDecimal("years_experience");
        String specialties = rs.getString("specialties");
        String bio = rs.getString("bio");
        String achievements = rs.getString("achievements");
        String certificateTitle = rs.getString("certificate_title");
        String submissionKey = rs.getString("submission_key");

        Timestamp createdTs = rs.getTimestamp("created_at");
        Instant createdAt = createdTs != null ? createdTs.toInstant() : null;

        Timestamp updatedTs = rs.getTimestamp("updated_at");
        Instant updatedAt = updatedTs != null ? updatedTs.toInstant() : null;

        return new TrainerApplication(
                id,
                trainerId,
                status,
                submittedAt,
                reviewedAt,
                reviewedBy,
                rejectionReason,
                reviewNotes,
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
                Collections.emptyList(),
                Collections.emptyList(),
                Collections.emptyList(),
                createdAt,
                updatedAt
        );
    };

    public TrainerApplicationPersistenceAdapter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
        this.namedParameterJdbcTemplate = new NamedParameterJdbcTemplate(jdbcTemplate);
    }

    @Override
    public boolean hasActiveApplication(UUID trainerId) {
        Boolean exists = jdbcTemplate.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM fitness.trainer_applications WHERE trainer_id = ? AND status = 'PENDING'::fitness.trainer_verification_state)",
                Boolean.class,
                trainerId
        );
        return Boolean.TRUE.equals(exists);
    }

    @Override
    public Optional<TrainerApplication> findCurrentByTrainerId(UUID trainerId) {
        String sql = "SELECT " + BASE_COLUMNS + """
                FROM fitness.trainer_applications
                WHERE trainer_id = ?
                ORDER BY CASE WHEN status = 'PENDING'::fitness.trainer_verification_state THEN 0 ELSE 1 END,
                         submitted_at DESC,
                         id DESC
                LIMIT 1
                """;

        List<TrainerApplication> list = jdbcTemplate.query(sql, applicationRowMapper, trainerId);
        if (list.isEmpty()) {
            return Optional.empty();
        }

        return Optional.of(populateAttachments(list.get(0)));
    }

    @Override
    public Optional<TrainerApplication> findByTrainerIdAndSubmissionKey(UUID trainerId, String submissionKey) {
        if (trainerId == null || submissionKey == null || submissionKey.isBlank()) {
            return Optional.empty();
        }
        String sql = "SELECT " + BASE_COLUMNS + """
                FROM fitness.trainer_applications
                WHERE trainer_id = ? AND submission_key = ?
                LIMIT 1
                """;
        List<TrainerApplication> list = jdbcTemplate.query(sql, applicationRowMapper, trainerId, submissionKey);
        if (list.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(populateAttachments(list.get(0)));
    }

    @Override
    public Optional<TrainerApplication> findById(UUID id) {
        String sql = "SELECT " + BASE_COLUMNS + """
                FROM fitness.trainer_applications
                WHERE id = ?
                """;
        List<TrainerApplication> list = jdbcTemplate.query(sql, applicationRowMapper, id);
        if (list.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(populateAttachments(list.get(0)));
    }

    @Override
    public Optional<TrainerApplication> findByIdForUpdate(UUID id) {
        String sql = "SELECT " + BASE_COLUMNS + """
                FROM fitness.trainer_applications
                WHERE id = ?
                FOR UPDATE
                """;
        List<TrainerApplication> list = jdbcTemplate.query(sql, applicationRowMapper, id);
        if (list.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(populateAttachments(list.get(0)));
    }

    @Override
    public List<TrainerApplication> findApplications(TrainerVerificationStatus status, long offset, int limit) {
        String sql;
        List<TrainerApplication> apps;
        if (status != null) {
            sql = "SELECT " + BASE_COLUMNS + """
                    FROM fitness.trainer_applications
                    WHERE status = ?::fitness.trainer_verification_state
                    ORDER BY submitted_at DESC, id DESC
                    LIMIT ? OFFSET ?
                    """;
            apps = jdbcTemplate.query(sql, applicationRowMapper, status.name(), limit, offset);
        } else {
            sql = "SELECT " + BASE_COLUMNS + """
                    FROM fitness.trainer_applications
                    ORDER BY submitted_at DESC, id DESC
                    LIMIT ? OFFSET ?
                    """;
            apps = jdbcTemplate.query(sql, applicationRowMapper, limit, offset);
        }

        if (apps.isEmpty()) {
            return List.of();
        }

        return populateAttachmentsBatch(apps);
    }

    @Override
    public long countApplications(TrainerVerificationStatus status) {
        if (status != null) {
            String sql = "SELECT count(*) FROM fitness.trainer_applications WHERE status = ?::fitness.trainer_verification_state";
            Long count = jdbcTemplate.queryForObject(sql, Long.class, status.name());
            return count != null ? count : 0L;
        } else {
            String sql = "SELECT count(*) FROM fitness.trainer_applications";
            Long count = jdbcTemplate.queryForObject(sql, Long.class);
            return count != null ? count : 0L;
        }
    }

    @Override
    public List<TrainerApplication> findApplications(TrainerVerificationStatus status, String search, long offset, int limit) {
        var parameters = searchParameters(status, search).addValue("limit", limit).addValue("offset", offset);
        var apps = namedParameterJdbcTemplate.query("SELECT a.* " + searchFrom(status)
                + " ORDER BY a.submitted_at DESC, a.id DESC LIMIT :limit OFFSET :offset", parameters, applicationRowMapper);
        return apps.isEmpty() ? List.of() : populateAttachmentsBatch(apps);
    }

    @Override
    public long countApplications(TrainerVerificationStatus status, String search) {
        Long count = namedParameterJdbcTemplate.queryForObject("SELECT count(*) " + searchFrom(status),
                searchParameters(status, search), Long.class);
        return count == null ? 0L : count;
    }

    private String searchFrom(TrainerVerificationStatus status) {
        // Literal, case-insensitive substring search; '%' and '_' are not wildcards.
        return """
                FROM fitness.trainer_applications a
                JOIN fitness.users u ON u.id = a.trainer_id
                WHERE (strpos(lower(u.display_name), lower(:search)) > 0
                    OR strpos(lower(u.email::text), lower(:search)) > 0)
                """ + (status == null ? "" : " AND a.status = CAST(:status AS fitness.trainer_verification_state)");
    }

    private MapSqlParameterSource searchParameters(TrainerVerificationStatus status, String search) {
        var parameters = new MapSqlParameterSource("search", search);
        if (status != null) parameters.addValue("status", status.name());
        return parameters;
    }

    @Override
    public int updateDecision(
            UUID applicationId,
            TrainerVerificationStatus newStatus,
            Instant reviewedAt,
            UUID reviewedBy,
            String rejectionReason,
            String reviewNotes,
            Instant updatedAt
    ) {
        String sql = """
                UPDATE fitness.trainer_applications SET
                    status = ?::fitness.trainer_verification_state,
                    reviewed_at = ?,
                    reviewed_by = ?,
                    rejection_reason = ?,
                    review_notes = ?,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING'::fitness.trainer_verification_state
                """;
        return jdbcTemplate.update(
                sql,
                newStatus.name(),
                Timestamp.from(reviewedAt),
                reviewedBy,
                rejectionReason,
                reviewNotes,
                Timestamp.from(updatedAt),
                applicationId
        );
    }

    @Override
    public void recordStatusHistory(
            UUID applicationId,
            TrainerVerificationStatus fromStatus,
            TrainerVerificationStatus toStatus,
            UUID changedBy,
            String reason,
            Instant changedAt
    ) {
        String sql = """
                INSERT INTO fitness.trainer_application_status_history (
                    id, trainer_application_id, from_status, to_status,
                    changed_by, reason, changed_at
                ) VALUES (
                    gen_random_uuid(), ?, ?::fitness.trainer_verification_state, ?::fitness.trainer_verification_state,
                    ?, ?, ?
                )
                """;
        jdbcTemplate.update(
                sql,
                applicationId,
                fromStatus.name(),
                toStatus.name(),
                changedBy,
                reason,
                Timestamp.from(changedAt)
        );
    }

    @Override
    public TrainerApplication save(TrainerApplication application) {
        String insertAppSql = """
                INSERT INTO fitness.trainer_applications (
                    id, trainer_id, status, submitted_at, reviewed_at, reviewed_by,
                    rejection_reason, review_notes, applicant_note,
                    full_name, date_of_birth, gender, contact_email, contact_phone,
                    years_experience, specialties, bio, achievements, certificate_title,
                    submission_key, created_at, updated_at
                ) VALUES (
                    ?, ?, ?::fitness.trainer_verification_state, ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?, ?, ?
                )
                """;

        jdbcTemplate.update(
                insertAppSql,
                application.id(),
                application.trainerId(),
                application.status().name(),
                Timestamp.from(application.submittedAt()),
                application.reviewedAt() != null ? Timestamp.from(application.reviewedAt()) : null,
                application.reviewedBy(),
                application.rejectionReason(),
                application.reviewNotes(),
                application.applicantNote(),
                application.fullName(),
                application.dateOfBirth() != null ? Date.valueOf(application.dateOfBirth()) : null,
                application.gender(),
                application.contactEmail(),
                application.contactPhone(),
                application.yearsExperience(),
                application.specialties(),
                application.bio(),
                application.achievements(),
                application.certificateTitle(),
                application.submissionKey(),
                Timestamp.from(application.createdAt()),
                Timestamp.from(application.updatedAt())
        );

        if (!application.certificateIds().isEmpty()) {
            String insertCertSql = """
                    INSERT INTO fitness.trainer_application_certificates (
                        trainer_application_id, certificate_id, created_at
                    ) VALUES (?, ?, ?)
                    """;
            List<Object[]> certBatch = application.certificateIds().stream()
                    .map(certId -> new Object[]{application.id(), certId, Timestamp.from(application.createdAt())})
                    .toList();
            jdbcTemplate.batchUpdate(insertCertSql, certBatch);
        }

        if (!application.documentMediaIds().isEmpty()) {
            String insertDocSql = """
                    INSERT INTO fitness.trainer_verification_documents (
                        id, trainer_application_id, media_id, document_type, created_at
                    ) VALUES (gen_random_uuid(), ?, ?, 'VERIFICATION_DOCUMENT', ?)
                    """;
            List<Object[]> docBatch = application.documentMediaIds().stream()
                    .map(mediaId -> new Object[]{application.id(), mediaId, Timestamp.from(application.createdAt())})
                    .toList();
            jdbcTemplate.batchUpdate(insertDocSql, docBatch);
        }

        String insertHistorySql = """
                INSERT INTO fitness.trainer_application_status_history (
                    id, trainer_application_id, from_status, to_status,
                    changed_by, reason, changed_at
                ) VALUES (
                    gen_random_uuid(), ?, null, ?::fitness.trainer_verification_state,
                    ?, ?, ?
                )
                """;
        jdbcTemplate.update(
                insertHistorySql,
                application.id(),
                application.status().name(),
                application.trainerId(),
                "Application submitted by trainer",
                Timestamp.from(application.createdAt())
        );

        return populateAttachments(application);
    }

    private List<TrainerApplication> populateAttachmentsBatch(List<TrainerApplication> apps) {
        if (apps.isEmpty()) {
            return List.of();
        }

        List<UUID> applicationIds = apps.stream().map(TrainerApplication::id).toList();

        String certSql = """
                SELECT trainer_application_id, certificate_id
                FROM fitness.trainer_application_certificates
                WHERE trainer_application_id IN (:applicationIds)
                ORDER BY certificate_id
                """;
        MapSqlParameterSource certParams = new MapSqlParameterSource("applicationIds", applicationIds);
        Map<UUID, List<UUID>> certsByAppId = new HashMap<>();
        namedParameterJdbcTemplate.query(certSql, certParams, rs -> {
            UUID appId = (UUID) rs.getObject("trainer_application_id");
            UUID certId = (UUID) rs.getObject("certificate_id");
            certsByAppId.computeIfAbsent(appId, k -> new ArrayList<>()).add(certId);
        });

        String docSql = """
                SELECT tvd.trainer_application_id, mf.id, mf.original_filename, mf.content_type,
                       mf.size_bytes, mf.scan_status, tvd.document_type, mf.created_at
                FROM fitness.trainer_verification_documents tvd
                JOIN fitness.media_files mf ON mf.id = tvd.media_id
                WHERE tvd.trainer_application_id IN (:applicationIds)
                  AND mf.deleted_at IS NULL
                ORDER BY mf.created_at ASC, mf.id ASC
                """;
        MapSqlParameterSource docParams = new MapSqlParameterSource("applicationIds", applicationIds);
        Map<UUID, List<UUID>> docIdsByAppId = new HashMap<>();
        Map<UUID, List<TrainerVerificationDocumentInfo>> docInfoByAppId = new HashMap<>();
        namedParameterJdbcTemplate.query(docSql, docParams, rs -> {
            UUID appId = (UUID) rs.getObject("trainer_application_id");
            UUID mediaId = (UUID) rs.getObject("id");
            docIdsByAppId.computeIfAbsent(appId, k -> new ArrayList<>()).add(mediaId);
            docInfoByAppId.computeIfAbsent(appId, k -> new ArrayList<>())
                    .add(new TrainerVerificationDocumentInfo(
                            mediaId,
                            rs.getString("original_filename"),
                            rs.getString("content_type"),
                            rs.getLong("size_bytes"),
                            rs.getString("scan_status"),
                            rs.getString("document_type"),
                            rs.getTimestamp("created_at").toInstant()
                    ));
        });

        return apps.stream()
                .map(app -> new TrainerApplication(
                        app.id(),
                        app.trainerId(),
                        app.status(),
                        app.submittedAt(),
                        app.reviewedAt(),
                        app.reviewedBy(),
                        app.rejectionReason(),
                        app.reviewNotes(),
                        app.applicantNote(),
                        app.fullName(),
                        app.dateOfBirth(),
                        app.gender(),
                        app.contactEmail(),
                        app.contactPhone(),
                        app.yearsExperience(),
                        app.specialties(),
                        app.bio(),
                        app.achievements(),
                        app.certificateTitle(),
                        app.submissionKey(),
                        certsByAppId.getOrDefault(app.id(), List.of()),
                        docIdsByAppId.getOrDefault(app.id(), List.of()),
                        docInfoByAppId.getOrDefault(app.id(), List.of()),
                        app.createdAt(),
                        app.updatedAt()
                ))
                .toList();
    }

    private TrainerApplication populateAttachments(TrainerApplication app) {
        List<UUID> certIds = loadCertificateIds(app.id());
        List<UUID> mediaIds = loadDocumentMediaIds(app.id());
        List<TrainerVerificationDocumentInfo> docs = findDocumentsByApplicationId(app.id());
        return new TrainerApplication(
                app.id(),
                app.trainerId(),
                app.status(),
                app.submittedAt(),
                app.reviewedAt(),
                app.reviewedBy(),
                app.rejectionReason(),
                app.reviewNotes(),
                app.applicantNote(),
                app.fullName(),
                app.dateOfBirth(),
                app.gender(),
                app.contactEmail(),
                app.contactPhone(),
                app.yearsExperience(),
                app.specialties(),
                app.bio(),
                app.achievements(),
                app.certificateTitle(),
                app.submissionKey(),
                certIds,
                mediaIds,
                docs,
                app.createdAt(),
                app.updatedAt()
        );
    }

    private List<UUID> loadCertificateIds(UUID applicationId) {
        String sql = "SELECT certificate_id FROM fitness.trainer_application_certificates WHERE trainer_application_id = ? ORDER BY certificate_id";
        return jdbcTemplate.query(sql, (rs, rowNum) -> (UUID) rs.getObject("certificate_id"), applicationId);
    }

    private List<UUID> loadDocumentMediaIds(UUID applicationId) {
        String sql = "SELECT media_id FROM fitness.trainer_verification_documents WHERE trainer_application_id = ? ORDER BY media_id";
        return jdbcTemplate.query(sql, (rs, rowNum) -> (UUID) rs.getObject("media_id"), applicationId);
    }

    @Override
    public UUID saveMediaFile(
            UUID mediaId,
            UUID ownerUserId,
            String bucketName,
            String objectKey,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String checksumSha256,
            String scanStatus,
            Instant createdAt
    ) {
        String sql = """
                INSERT INTO fitness.media_files (
                    id, owner_user_id, storage_provider, bucket_name, object_key,
                    original_filename, content_type, size_bytes, checksum_sha256,
                    media_purpose, visibility, scan_status, created_at
                ) VALUES (
                    ?, ?, 'S3', ?, ?,
                    ?, ?, ?, ?,
                    'VERIFICATION_DOCUMENT', 'PRIVATE', ?, ?
                )
                """;
        jdbcTemplate.update(
                sql,
                mediaId,
                ownerUserId,
                bucketName,
                objectKey,
                originalFilename,
                contentType,
                sizeBytes,
                checksumSha256,
                scanStatus,
                Timestamp.from(createdAt)
        );
        return mediaId;
    }

    @Override
    public List<TrainerVerificationDocumentInfo> findDocumentsByApplicationId(UUID applicationId) {
        String sql = """
                SELECT mf.id, mf.original_filename, mf.content_type, mf.size_bytes, mf.scan_status, tvd.document_type, mf.created_at
                FROM fitness.trainer_verification_documents tvd
                JOIN fitness.media_files mf ON mf.id = tvd.media_id
                WHERE tvd.trainer_application_id = ?
                  AND mf.deleted_at IS NULL
                ORDER BY mf.created_at ASC, mf.id ASC
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> new TrainerVerificationDocumentInfo(
                (UUID) rs.getObject("id"),
                rs.getString("original_filename"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("scan_status"),
                rs.getString("document_type"),
                rs.getTimestamp("created_at").toInstant()
        ), applicationId);
    }

    @Override
    public Optional<com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent> findDocumentContent(UUID applicationId, UUID mediaId) {
        String sql = """
                SELECT mf.id, mf.original_filename, mf.content_type, mf.size_bytes, mf.scan_status
                FROM fitness.trainer_verification_documents tvd
                JOIN fitness.media_files mf ON mf.id = tvd.media_id
                WHERE tvd.trainer_application_id = ?
                  AND tvd.media_id = ?
                  AND mf.deleted_at IS NULL
                """;
        List<com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent> list = jdbcTemplate.query(sql, (rs, rowNum) -> new com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent(
                (UUID) rs.getObject("id"),
                rs.getString("original_filename"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("scan_status"),
                new byte[0]
        ), applicationId, mediaId);

        return list.isEmpty() ? Optional.empty() : Optional.of(list.get(0));
    }

    @Override
    public Optional<com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent> findOwnDocumentContent(UUID ownerUserId, UUID mediaId) {
        String sql = """
                SELECT mf.id, mf.original_filename, mf.content_type, mf.size_bytes, mf.scan_status
                FROM fitness.media_files mf
                WHERE mf.id = ?
                  AND mf.owner_user_id = ?
                  AND mf.media_purpose = 'VERIFICATION_DOCUMENT'
                  AND mf.deleted_at IS NULL
                """;
        List<com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent> list = jdbcTemplate.query(sql, (rs, rowNum) -> new com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentContent(
                (UUID) rs.getObject("id"),
                rs.getString("original_filename"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("scan_status"),
                new byte[0]
        ), mediaId, ownerUserId);

        return list.isEmpty() ? Optional.empty() : Optional.of(list.get(0));
    }

    @Override
    public List<OwnedVerificationMediaMetadata> findOwnedVerificationMediaMetadata(UUID ownerUserId, List<UUID> mediaIds) {
        if (mediaIds == null || mediaIds.isEmpty()) {
            return List.of();
        }
        String sql = """
                SELECT mf.id, mf.content_type, mf.scan_status, mf.checksum_sha256
                FROM fitness.media_files mf
                WHERE mf.id IN (:mediaIds)
                  AND mf.owner_user_id = :ownerUserId
                  AND mf.media_purpose = 'VERIFICATION_DOCUMENT'
                  AND mf.deleted_at IS NULL
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("mediaIds", mediaIds)
                .addValue("ownerUserId", ownerUserId);
        return namedParameterJdbcTemplate.query(sql, params, (rs, rowNum) -> new OwnedVerificationMediaMetadata(
                (UUID) rs.getObject("id"),
                rs.getString("content_type"),
                rs.getString("scan_status"),
                rs.getString("checksum_sha256")
        ));
    }

    @Override
    public void saveIdentityUploadSession(
            UUID mediaId,
            UUID trainerId,
            String documentType,
            String collectionSessionId,
            int imageWidth,
            int imageHeight,
            Instant createdAt
    ) {
        String sql = """
                INSERT INTO fitness.trainer_identity_upload_sessions (
                    media_id, trainer_id, document_type, collection_session_id,
                    image_width, image_height, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (media_id) DO UPDATE SET
                    document_type = EXCLUDED.document_type,
                    collection_session_id = EXCLUDED.collection_session_id,
                    image_width = EXCLUDED.image_width,
                    image_height = EXCLUDED.image_height
                """;
        jdbcTemplate.update(
                sql,
                mediaId,
                trainerId,
                documentType,
                collectionSessionId,
                imageWidth,
                imageHeight,
                Timestamp.from(createdAt)
        );
    }

    @Override
    public List<IdentityUploadSessionRecord> findIdentityUploadSessions(UUID trainerId, List<UUID> mediaIds) {
        if (mediaIds == null || mediaIds.isEmpty()) {
            return List.of();
        }
        String sql = """
                SELECT media_id, trainer_id, document_type, collection_session_id, image_width, image_height
                FROM fitness.trainer_identity_upload_sessions
                WHERE trainer_id = :trainerId
                  AND media_id IN (:mediaIds)
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("trainerId", trainerId)
                .addValue("mediaIds", mediaIds);
        return namedParameterJdbcTemplate.query(sql, params, (rs, rowNum) -> new IdentityUploadSessionRecord(
                (UUID) rs.getObject("media_id"),
                (UUID) rs.getObject("trainer_id"),
                rs.getString("document_type"),
                rs.getString("collection_session_id"),
                rs.getInt("image_width"),
                rs.getInt("image_height")
        ));
    }

    @Override
    public void saveIdentityVerificationDocuments(UUID applicationId, UUID idCardFrontMediaId, UUID idCardBackMediaId, UUID faceCaptureMediaId, Instant createdAt) {
        String sql = """
                INSERT INTO fitness.trainer_verification_documents (
                    id, trainer_application_id, media_id, document_type, created_at
                ) VALUES (gen_random_uuid(), ?, ?, ?, ?)
                ON CONFLICT (trainer_application_id, media_id) DO UPDATE SET document_type = EXCLUDED.document_type
                """;
        Timestamp ts = Timestamp.from(createdAt);
        List<Object[]> batch = new ArrayList<>();
        if (idCardFrontMediaId != null) {
            batch.add(new Object[]{applicationId, idCardFrontMediaId, "ID_CARD_FRONT", ts});
        }
        if (idCardBackMediaId != null) {
            batch.add(new Object[]{applicationId, idCardBackMediaId, "ID_CARD_BACK", ts});
        }
        if (faceCaptureMediaId != null) {
            batch.add(new Object[]{applicationId, faceCaptureMediaId, "FACE_CAPTURE", ts});
        }
        if (!batch.isEmpty()) {
            jdbcTemplate.batchUpdate(sql, batch);
        }
    }

    @Override
    public boolean hasAnyTrainerMediaReference(UUID mediaId) {
        if (mediaId == null) {
            return false;
        }
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM fitness.trainer_identity_upload_sessions WHERE media_id = ?
                    UNION ALL SELECT 1 FROM fitness.trainer_verification_documents WHERE media_id = ?
                    UNION ALL SELECT 1 FROM fitness.trainer_certificates WHERE document_media_id = ?
                )
                """, Boolean.class, mediaId, mediaId, mediaId));
    }

    @Override
    public List<com.fitnesscoaching.platform.modules.trainer.domain.TrainerCertificateInfo> findCertificatesByApplicationId(UUID applicationId) {
        String sql = """
                SELECT tc.id, tc.name, tc.issuer, tc.credential_number, tc.issued_on, tc.expires_on,
                       tc.verification_status, tc.document_media_id, tc.created_at
                FROM fitness.trainer_application_certificates tac
                JOIN fitness.trainer_certificates tc ON tc.id = tac.certificate_id
                WHERE tac.trainer_application_id = ?
                ORDER BY tc.created_at ASC, tc.id ASC
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> new com.fitnesscoaching.platform.modules.trainer.domain.TrainerCertificateInfo(
                (UUID) rs.getObject("id"),
                rs.getString("name"),
                rs.getString("issuer"),
                rs.getString("credential_number"),
                rs.getDate("issued_on") != null ? rs.getDate("issued_on").toLocalDate() : null,
                rs.getDate("expires_on") != null ? rs.getDate("expires_on").toLocalDate() : null,
                rs.getString("verification_status"),
                (UUID) rs.getObject("document_media_id"),
                rs.getTimestamp("created_at").toInstant()
        ), applicationId);
    }
}
