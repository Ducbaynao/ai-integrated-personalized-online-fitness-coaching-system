package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.user.application.port.in.SocialIdentityQuery;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ChatPreviews {
    private final JdbcTemplate db;
    private final SocialIdentityQuery identities;
    public ChatPreviews(JdbcTemplate db, SocialIdentityQuery identities) {
        this.db = db;
        this.identities = identities;
    }

    public record Notice(UUID conversationId, String channel, UUID senderId, String senderName, String preview, boolean unread) {}
    record Summary(String text, Instant sentAt, int unread) {}
    static final Summary EMPTY = new Summary(null, null, 0);
    static final String LABEL = """
        CASE WHEN m.content_revoked_at IS NOT NULL THEN 'Tin nhắn đã thu hồi'
             WHEN m.content_kind='PHOTO' OR m.message_type::text='IMAGE' THEN 'Ảnh'
             WHEN m.content_kind='PLAN' THEN 'Đã chia sẻ giáo án'
             WHEN m.content_kind='VOICE' THEN 'Tin nhắn thoại'
             WHEN m.content_kind IS NOT NULL OR m.shared_entity_type IS NOT NULL THEN 'Đã chia sẻ nội dung'
             WHEN m.message_type::text='FILE' THEN 'Tệp đính kèm'
             ELSE left(m.body,180) END
        """;

    // Only called with the already authorized conversation page.
    static Map<UUID, Summary> summaries(JdbcTemplate db, UUID actor, List<UUID> ids) {
        Map<UUID, Summary> result = new HashMap<>();
        if (ids.isEmpty()) return result;
        db.query("SELECT DISTINCT ON (m.conversation_id) m.conversation_id, " + LABEL + """
               , m.sent_at, count(r.message_id) OVER (PARTITION BY m.conversation_id)
               FROM fitness.messages m
               LEFT JOIN fitness.message_read_receipts r ON r.message_id=m.id AND r.user_id=?
                   AND r.read_at IS NULL AND m.content_revoked_at IS NULL
               WHERE m.deleted_at IS NULL AND m.conversation_id=ANY(?::uuid[])
               ORDER BY m.conversation_id,m.sent_at DESC,m.id DESC
               """, rs -> { result.put(rs.getObject(1,UUID.class),
                    new Summary(rs.getString(2),rs.getTimestamp(3).toInstant(),rs.getInt(4))); },
                actor, ids.toArray(UUID[]::new));
        return result;
    }

    // Both accounts must qualify, and at least one must be a student without a trainer role.
    // No coaching period, capacity or permission grant is required for friendship.
    static final String FRIEND_PAIR = """
        (SELECT count(*)=2 AND bool_or(NOT roles.trainer)
           FROM fitness.users u
           CROSS JOIN LATERAL (
             SELECT count(*) FILTER (WHERE r.code='TRAINER')>0 AS trainer,
                    count(*) FILTER (WHERE r.code='STUDENT')>0 AS student
               FROM fitness.user_roles ur JOIN fitness.roles r ON r.id=ur.role_id
              WHERE ur.user_id=u.id AND ur.revoked_at IS NULL
           ) roles
          WHERE u.id IN (c.user_low,c.user_high) AND u.status='ACTIVE'
            AND CASE WHEN roles.trainer THEN EXISTS (
                  SELECT FROM fitness.trainer_profiles t WHERE t.user_id=u.id AND t.is_active
                    AND t.verification_status='VERIFIED' AND t.activity_status='ACTIVE')
                ELSE roles.student AND EXISTS (
                  SELECT FROM fitness.student_profiles s WHERE s.user_id=u.id)
                END)
        """;
    static final String ELIGIBLE_PENDING = "(c.status='PENDING' AND " + FRIEND_PAIR + ")";
    public static final String INBOX_FILTER = """
        AND (related_entity_type <> 'SOCIAL_CONNECTION' OR EXISTS (
            SELECT FROM fitness.social_connections c WHERE c.id=notifications.related_entity_id
            AND c.requested_by<>notifications.recipient_user_id
            AND notifications.recipient_user_id IN (c.user_low,c.user_high) AND
        """ + ELIGIBLE_PENDING + """
        ))
        AND (related_entity_type <> 'MESSAGE' OR EXISTS (
            SELECT 1
             FROM fitness.messages m JOIN fitness.message_read_receipts r ON r.message_id=m.id
             JOIN fitness.conversations c ON c.id=m.conversation_id
             JOIN fitness.conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=r.user_id
             LEFT JOIN fitness.social_chat_threads t ON t.conversation_id=c.id
             LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
             WHERE m.id=notifications.related_entity_id AND m.deleted_at IS NULL AND m.content_revoked_at IS NULL
               AND r.user_id=notifications.recipient_user_id AND m.sender_id<>r.user_id AND cm.left_at IS NULL
               AND c.coaching_period_id IS NOT DISTINCT FROM notifications.coaching_period_id
               AND (c.coaching_period_id IS NOT NULL OR t.kind='GROUP' OR sc.status='ACCEPTED')
        ))
        """;

    public boolean pending(UUID actor, UUID pair) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT FROM fitness.social_connections c
                WHERE id=? AND requested_by<>? AND ? IN (user_low,user_high) AND
            """ + ELIGIBLE_PENDING + ")",Boolean.class,pair,actor,actor));
    }

    public Notice notice(UUID actor, UUID message, UUID period) {
        return notices(actor, List.of(message), java.util.Collections.singletonMap(message, period)).get(message);
    }

    public Map<UUID,Notice> notices(UUID actor, Collection<UUID> messages, Map<UUID, UUID> periods) {
        if (messages.isEmpty()) return Map.of();
        record Row(UUID id, UUID thread, UUID sender, UUID period, String preview, boolean unread) {}
        var rows = db.query("SELECT m.id,m.conversation_id,m.sender_id,c.coaching_period_id,r.read_at IS NULL," + LABEL + """
             FROM fitness.messages m JOIN fitness.message_read_receipts r ON r.message_id=m.id
             JOIN fitness.conversations c ON c.id=m.conversation_id
             JOIN fitness.conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=r.user_id
             LEFT JOIN fitness.social_chat_threads t ON t.conversation_id=c.id
             LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
             WHERE m.id=ANY(?::uuid[]) AND m.deleted_at IS NULL AND m.content_revoked_at IS NULL
               AND r.user_id=? AND m.sender_id<>r.user_id AND cm.left_at IS NULL
               AND (c.coaching_period_id IS NOT NULL OR t.kind='GROUP' OR sc.status='ACCEPTED')
             """, (rs,n)->new Row(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                 rs.getObject(3,UUID.class),rs.getObject(4,UUID.class),rs.getString(6),rs.getBoolean(5)),
                 messages.toArray(UUID[]::new),actor);
        var names = identities.displayNames(rows.stream().map(Row::sender).distinct().toList());
        Map<UUID,Notice> result = new HashMap<>();
        for (Row row : rows) {
            if (!Objects.equals(periods.get(row.id()), row.period()) || !names.containsKey(row.sender())) continue;
            result.put(row.id(), new Notice(row.thread(),row.period()==null?"SOCIAL":"COACHING",
                row.sender(),names.get(row.sender()),row.preview(),row.unread()));
        }
        return result;
    }
}
