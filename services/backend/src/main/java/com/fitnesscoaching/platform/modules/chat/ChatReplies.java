package com.fitnesscoaching.platform.modules.chat;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

final class ChatReplies {
    private ChatReplies() {}

    static boolean available(JdbcTemplate db, UUID conversationId, UUID target) {
        return target == null || !db.queryForList("""
                SELECT id FROM fitness.messages
                WHERE conversation_id=? AND id=? AND deleted_at IS NULL AND content_revoked_at IS NULL
                FOR SHARE
                """, UUID.class, conversationId, target).isEmpty();
    }
}
