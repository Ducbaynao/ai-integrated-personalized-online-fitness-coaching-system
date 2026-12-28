package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkflowErasure;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/**
 * Removes private workflow draft revisions, conversation contexts, and turn links for an erased account,
 * leaving minimal tombstones on ai_workflow_drafts without deleting media_files referenced by other domains.
 */
@Service
public class AiWorkflowErasureService implements AiWorkflowErasure {

    private final JdbcTemplate jdbcTemplate;
    private final AccountErasureFence erasureFence;

    public AiWorkflowErasureService(JdbcTemplate jdbcTemplate, AccountErasureFence erasureFence) {
        this.jdbcTemplate = jdbcTemplate;
        this.erasureFence = erasureFence;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void minimizeWorkflowData(UUID userId, UUID erasureRequestId) {
        if (userId == null || erasureRequestId == null) {
            return;
        }
        if (!erasureFence.lockCleanupAuthorized(userId, erasureRequestId)) {
            throw new IllegalStateException("Erasure authorization failed for workflow cleanup.");
        }

        // 1. Delete command receipts/in-flight operations belonging to this actor or affected drafts
        jdbcTemplate.update("""
                DELETE FROM fitness.ai_workflow_command_receipts
                WHERE actor_id = ?
                   OR draft_id IN (
                    SELECT id FROM fitness.ai_workflow_drafts
                    WHERE actor_id = ? OR subject_id = ?
                )
                """, userId, userId, userId);

        // 2. Delete private structured conversation contexts owned by or about this user
        jdbcTemplate.update(
                "DELETE FROM fitness.ai_conversation_contexts WHERE actor_id = ? OR subject_id = ?",
                userId, userId
        );

        // 2. Unlink draft references from turns belonging to affected drafts
        jdbcTemplate.update("""
                UPDATE fitness.ai_conversation_turns
                SET workflow_draft_id = NULL,
                    feedback_rating = NULL,
                    feedback_reason = NULL,
                    time_context_json = NULL,
                    proposal_draft_json = NULL
                WHERE workflow_draft_id IN (
                    SELECT id FROM fitness.ai_workflow_drafts
                    WHERE actor_id = ? OR subject_id = ?
                )
                   OR conversation_id IN (
                    SELECT id FROM fitness.ai_conversations
                    WHERE owner_user_id = ? OR subject_id = ?
                )
                """, userId, userId, userId, userId);

        // 3. Delete immutable revision payloads/explanations/references for affected drafts
        jdbcTemplate.update("""
                DELETE FROM fitness.ai_workflow_draft_revisions
                WHERE draft_id IN (
                    SELECT id FROM fitness.ai_workflow_drafts
                    WHERE actor_id = ? OR subject_id = ?
                )
                   OR created_by_actor_id = ?
                """, userId, userId, userId);

        // 4. Tombstone non-erased drafts (keep stable UUID/status for audit provenance, strip creation key & expiry)
        jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_drafts
                SET status = CASE
                        WHEN status IN ('SAVED_TO_LIBRARY', 'INBODY_SAVED', 'MEAL_PLAN_SAVED', 'REJECTED', 'CANCELLED', 'FAILED') THEN status
                        ELSE 'CANCELLED'
                    END,
                    creation_operation_key = NULL,
                    expires_at = NULL,
                    erased_at = COALESCE(erased_at, clock_timestamp()),
                    erasure_request_id = COALESCE(erasure_request_id, ?),
                    updated_at = clock_timestamp()
                WHERE (actor_id = ? OR subject_id = ?)
                  AND erased_at IS NULL
                """, erasureRequestId, userId, userId);
    }
}
