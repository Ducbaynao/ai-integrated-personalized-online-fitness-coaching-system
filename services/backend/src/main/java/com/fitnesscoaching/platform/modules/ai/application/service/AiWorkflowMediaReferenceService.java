package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.media.application.port.out.NonChatMediaReferencePort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Set;
import java.util.UUID;

/**
 * Declares WF-07's foreign key from {@code fitness.ai_conversation_contexts.media_id}
 * to {@code fitness.media_files} so account-erasure media ownership verification does not
 * misclassify AI workflow-referenced objects as chat-only or fail closed on unknown FKs.
 */
@Service
public class AiWorkflowMediaReferenceService implements NonChatMediaReferencePort {

    private static final Set<MediaForeignKey> COVERED_FKS = Set.of(
            new MediaForeignKey("fitness", "ai_conversation_contexts", "media_id")
    );

    private final JdbcTemplate jdbcTemplate;

    public AiWorkflowMediaReferenceService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public Set<MediaForeignKey> coveredForeignKeys() {
        return COVERED_FKS;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public boolean isReferenced(UUID mediaId) {
        if (mediaId == null) {
            return false;
        }
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM fitness.ai_conversation_contexts WHERE media_id = ?)",
                Boolean.class,
                mediaId
        ));
    }
}
