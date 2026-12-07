package com.fitnesscoaching.platform.modules.media;

import com.fitnesscoaching.platform.modules.media.application.port.out.NonChatMediaReferencePort;
import com.fitnesscoaching.platform.modules.media.application.port.out.NonChatMediaReferencePort.MediaForeignKey;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Service
public class JdbcMediaErasureOwnership implements MediaErasureOwnership {

    private static final MediaForeignKey MESSAGE_ATTACHMENTS_FK =
            new MediaForeignKey("fitness", "message_attachments", "media_id");

    private static final Set<MediaForeignKey> CHAT_AND_WORKLIST_FKS = Set.of(
            new MediaForeignKey("fitness", "account_erasure_objects", "media_id"),
            MESSAGE_ATTACHMENTS_FK
    );

    private static final Set<MediaForeignKey> CORE_NON_CHAT_FKS = Set.of(
            new MediaForeignKey("fitness", "users", "avatar_media_id"),
            new MediaForeignKey("fitness", "exercise_media", "media_id"),
            new MediaForeignKey("fitness", "progress_photos", "media_id"),
            new MediaForeignKey("fitness", "food_analysis_requests", "image_media_id"),
            new MediaForeignKey("fitness", "user_report_attachments", "media_id"),
            new MediaForeignKey("fitness", "pose_analysis_sessions", "source_video_media_id"),
            new MediaForeignKey("fitness", "pose_keypoint_artifacts", "media_id"),
            new MediaForeignKey("fitness", "ai_conversation_turns", "attached_media_id")
    );

    private final JdbcTemplate jdbc;
    private final List<NonChatMediaReferencePort> nonChatReferencePorts;

    @Autowired
    public JdbcMediaErasureOwnership(
            JdbcTemplate jdbc,
            List<NonChatMediaReferencePort> nonChatReferencePorts
    ) {
        this.jdbc = jdbc;
        this.nonChatReferencePorts = nonChatReferencePorts == null ? List.of() : List.copyOf(nonChatReferencePorts);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public boolean hasNoNonChatReferences(UUID mediaId) {
        if (mediaId == null) {
            return false;
        }
        // Fail closed unless EVERY FK constraint pointing to fitness.media_files matches an exact
        // classified (schema, table, column) pair covered either by Chat/Worklist, core Media checks,
        // or a registered owner-module NonChatMediaReferencePort (e.g. V82 trainer_identity_upload_sessions).
        List<MediaForeignKey> actualFks = jdbc.query("""
                SELECT n.nspname,
                       c.relname,
                       (SELECT array_agg(a.attname::text ORDER BY u.ord)
                        FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
                        JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = u.attnum) AS cols
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE con.contype = 'f'
                  AND con.confrelid = 'fitness.media_files'::regclass
                """, (rs, rowNum) -> {
            java.sql.Array arr = rs.getArray("cols");
            String[] cols = arr == null ? new String[0] : (String[]) arr.getArray();
            if (cols.length != 1) {
                return null;
            }
            return new MediaForeignKey(rs.getString(1), rs.getString(2), cols[0]);
        });
        if (actualFks.isEmpty()) {
            return false;
        }

        Set<MediaForeignKey> allowedFks = new HashSet<>(CHAT_AND_WORKLIST_FKS);
        allowedFks.addAll(CORE_NON_CHAT_FKS);
        for (NonChatMediaReferencePort port : nonChatReferencePorts) {
            Set<MediaForeignKey> contributed = port.coveredForeignKeys();
            if (contributed != null) {
                allowedFks.addAll(contributed);
            }
        }

        Set<MediaForeignKey> actualSet = new HashSet<>();
        for (MediaForeignKey fk : actualFks) {
            if (fk == null || !allowedFks.contains(fk)) {
                return false;
            }
            actualSet.add(fk);
        }
        if (!actualSet.contains(MESSAGE_ATTACHMENTS_FK)) {
            return false;
        }

        for (NonChatMediaReferencePort port : nonChatReferencePorts) {
            if (port.isReferenced(mediaId)) {
                return false;
            }
        }

        return Boolean.FALSE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM fitness.users WHERE avatar_media_id=?
                    UNION ALL SELECT 1 FROM fitness.exercise_media WHERE media_id=?
                    UNION ALL SELECT 1 FROM fitness.progress_photos WHERE media_id=?
                    UNION ALL SELECT 1 FROM fitness.food_analysis_requests WHERE image_media_id=?
                    UNION ALL SELECT 1 FROM fitness.user_report_attachments WHERE media_id=?
                    UNION ALL SELECT 1 FROM fitness.pose_analysis_sessions WHERE source_video_media_id=?
                    UNION ALL SELECT 1 FROM fitness.pose_keypoint_artifacts WHERE media_id=?
                    UNION ALL SELECT 1 FROM fitness.ai_conversation_turns WHERE attached_media_id=?
                )
                """, Boolean.class, mediaId, mediaId, mediaId, mediaId,
                mediaId, mediaId, mediaId, mediaId));
    }
}
