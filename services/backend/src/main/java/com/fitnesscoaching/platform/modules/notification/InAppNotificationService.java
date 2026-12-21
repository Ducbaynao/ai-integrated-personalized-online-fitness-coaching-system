package com.fitnesscoaching.platform.modules.notification;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.chat.ChatFailure;
import com.fitnesscoaching.platform.modules.chat.ChatPreviews;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingNotificationAccessQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerCoachingEligibilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class InAppNotificationService implements ChatNotificationWriter, LifecycleNotificationWriter {
    private final JdbcTemplate jdbc;
    private final CurrentCoachingContextQuery contexts;
    private final UserAccountStatusQuery accounts;
    private final TrainerCoachingEligibilityQuery trainers;
    private final CoachingAuthorityQuery authority;
    private final CoachingNotificationAccessQuery coachingNotifications;
    private final ApplicationEventPublisher events;
    private final PushQueueWriter push;
    private final ChatPreviews previews;

    public InAppNotificationService(JdbcTemplate jdbc, CurrentCoachingContextQuery contexts,
                                    UserAccountStatusQuery accounts, TrainerCoachingEligibilityQuery trainers,
                                    CoachingAuthorityQuery authority,
                                    CoachingNotificationAccessQuery coachingNotifications,
                                    ApplicationEventPublisher events, PushQueueWriter push, ChatPreviews previews) {
        this.previews = previews;
        this.jdbc = jdbc; this.contexts = contexts; this.accounts = accounts; this.trainers = trainers;
        this.authority = authority;
        this.coachingNotifications = coachingNotifications;
        this.events = events;
        this.push = push;
    }

    public record Item(UUID id, String eventType, String title, String body, UUID messageId,
                       String relatedEntityType, UUID relatedEntityId,
                       UUID coachingPeriodId, Instant createdAt, Instant readAt, ChatPreviews.Notice chat) {}
    public record Page(List<Item> items, int page, int size, boolean hasMore, long unreadCount) {}

    /** Reminder authority is checked before enqueue and again on each read/send. */
    @Transactional
    public boolean canReadReminder(UUID actor, UUID student, UUID trainer, UUID period, String entityType, UUID entityId) {
        return actor != null && accounts.getAccountStatus(actor).orElse(null) == AccountStatus.ACTIVE
                && visible(actor, student, trainer, period, entityType, entityId);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void committed(UUID sourceEventId, String type, String entityType, UUID entityId,
                          UUID student, UUID trainer, UUID period, UUID actor, UUID recipient) {
        if (sourceEventId == null || type == null || entityType == null || entityId == null
                || !List.of("APPOINTMENT", "APPOINTMENT_REQUEST", "WORKOUT_SCHEDULE_PROPOSAL",
                    "WORKOUT_CHANGE_PROPOSAL", "NUTRITION_STRATEGY_PROPOSAL",
                     "COACHING_REQUEST", "COACHING_RESUME_REQUEST", "PLANNED_WORKOUT",
                     "WORKOUT_ATTENTION_SIGNAL", "REVIEW_ATTENTION_SIGNAL",
                     "COACHING_REVIEW_TASK").contains(entityType)
                || recipient == null || recipient.equals(actor)
                || !visible(recipient, student, trainer, period, entityType, entityId)
                || accounts.getAccountStatus(recipient).orElse(null) != AccountStatus.ACTIVE) return;
        UUID id = UUID.randomUUID();
        List<UUID> inserted = jdbc.query("""
                INSERT INTO fitness.notifications
                (id,recipient_user_id,event_type,title,body,related_entity_type,related_entity_id,
                 coaching_period_id,source_event_id,source_student_id,source_trainer_id)
                VALUES (?,?,?,'Thông báo mới','Bạn có cập nhật mới',?,?,?,?,?,?)
                ON CONFLICT DO NOTHING RETURNING id
                """, (rs, row) -> rs.getObject(1, UUID.class), id, recipient, type,
                entityType, entityId, period, sourceEventId, student, trainer);
        if (!inserted.isEmpty()) {
            jdbc.update("""
                    INSERT INTO fitness.notification_deliveries(notification_id,channel,status)
                    VALUES (?,'IN_APP','DELIVERED')
                    """, id);
            push.queue(id, recipient, type);
            events.publishEvent(new LifecycleNotificationWriter.Changed(recipient, id));
        }
    }

    private static final String SUPPORTED_NOTICE = """
                  AND ((event_type='CHAT_MESSAGE' AND related_entity_type='MESSAGE') OR (event_type='FRIEND_REQUEST' AND related_entity_type='SOCIAL_CONNECTION' AND inbox_visible)
                  OR related_entity_type IN ('APPOINTMENT','APPOINTMENT_REQUEST',
                      'WORKOUT_SCHEDULE_PROPOSAL','WORKOUT_CHANGE_PROPOSAL','NUTRITION_STRATEGY_PROPOSAL',
                       'COACHING_REQUEST','COACHING_RESUME_REQUEST',
                       'PLANNED_WORKOUT','WORKOUT_ATTENTION_SIGNAL','REVIEW_ATTENTION_SIGNAL',
                       'COACHING_REVIEW_TASK'))
                """;

    /** Push-only notices may be hidden from the inbox, but must still be supported. */
    @Transactional
    public boolean canReadNotice(UUID actor, UUID id) {
        if (actor == null || id == null || accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE)
            return false;
        return jdbc.query("""
                SELECT COALESCE(chat_student_id,source_student_id),
                       COALESCE(chat_trainer_id,source_trainer_id),coaching_period_id,
                       related_entity_type,related_entity_id
                FROM fitness.notifications WHERE id=? AND recipient_user_id=?
                """ + SUPPORTED_NOTICE, (rs, row) -> visible(actor, rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getString(4), rs.getObject(5, UUID.class)), id, actor)
                .stream().findFirst().orElse(false);
    }

    @Override
    @Transactional(readOnly = true)
    public java.util.Optional<UUID> sourcePeriod(String entityType, UUID entityId) {
        if (entityType == null || entityId == null) return java.util.Optional.empty();
        return jdbc.query("""
                SELECT coaching_period_id FROM fitness.notifications
                WHERE related_entity_type=? AND related_entity_id=?
                  AND event_type=? AND source_event_id IS NOT NULL
                ORDER BY created_at ASC,id ASC LIMIT 1
                """, (rs, row) -> rs.getObject(1, UUID.class), entityType, entityId,
                entityType + "_PENDING").stream().findFirst();
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void invitation(UUID recipient, UUID pair, long version) {
        UUID id = UUID.nameUUIDFromBytes(("friend:" + pair + ":" + version).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        jdbc.update("""
                INSERT INTO fitness.notifications(id,recipient_user_id,event_type,title,body,related_entity_type,related_entity_id)
                VALUES (?,?,'FRIEND_REQUEST','Lời mời kết bạn','Bạn có lời mời kết bạn mới','SOCIAL_CONNECTION',?)
                """,id,recipient,pair);
        jdbc.update("INSERT INTO fitness.notification_deliveries(notification_id,channel,status) VALUES (?,'IN_APP','DELIVERED')",id);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void closeInvitation(UUID pair) {
        jdbc.update("""
            UPDATE fitness.notifications SET inbox_visible=false
            WHERE related_entity_type='SOCIAL_CONNECTION' AND related_entity_id=? AND inbox_visible
            """,pair);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID messageCommitted(UUID recipient, UUID message, UUID period, UUID student, UUID trainer) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.notifications(id,recipient_user_id,event_type,title,body,
                  related_entity_type,related_entity_id,coaching_period_id,chat_student_id,chat_trainer_id)
                VALUES (?,?,'CHAT_MESSAGE','Tin nhắn mới','Bạn có tin nhắn mới','MESSAGE',?,?,?,?)
                """, id, recipient, message, period, student, trainer);
        jdbc.update("""
                INSERT INTO fitness.notification_deliveries(notification_id,channel,status)
                VALUES (?,'IN_APP','DELIVERED')
                """, id);
        push.queue(id, recipient, "CHAT_MESSAGE");
        return id;
    }

    // Current Coaching authority locks the grant row, so this transaction must not be read-only.
    @Transactional
    public Page list(UUID actor, int page, int size) {
        return list(actor, page, size, false);
    }

    @Transactional
    public Page list(UUID actor, int page, int size, boolean unreadOnly) {
        validatePage(page, size);
        requireAccount(actor);
        var visible = inbox(actor,unreadOnly);
        String filter = visible.filter();
        UUID[] authorizedIds = visible.ids();
        long unreadCount = jdbc.queryForObject("SELECT count(*) " + filter + " AND read_at IS NULL",
                Long.class, actor, unreadOnly, authorizedIds);
        var candidates = jdbc.query("SELECT id,event_type,title,body,related_entity_type,related_entity_id,coaching_period_id,created_at,read_at "
                + filter + " ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?", (rs, row) ->
                new Item(rs.getObject("id", UUID.class), rs.getString("event_type"), rs.getString("title"),
                    rs.getString("body"), "MESSAGE".equals(rs.getString("related_entity_type"))
                            ? rs.getObject("related_entity_id", UUID.class) : null,
                    rs.getString("related_entity_type"), rs.getObject("related_entity_id", UUID.class),
                    rs.getObject("coaching_period_id", UUID.class), rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("read_at") == null ? null : rs.getTimestamp("read_at").toInstant(),
                    null), actor, unreadOnly, authorizedIds, size+1, (long) page*size);
        var rows = candidates.subList(0,Math.min(size,candidates.size()));
        var periods = new java.util.HashMap<UUID,UUID>();
        for (Item item : rows) if (item.messageId()!=null) periods.put(item.messageId(),item.coachingPeriodId());
        var chats = previews.notices(actor, periods.keySet(), periods);
        var items = rows.stream().filter(item -> item.messageId()==null || chats.containsKey(item.messageId()))
                .map(item -> item.messageId()==null ? item : new Item(item.id(),item.eventType(),item.title(),
                        item.body(),item.messageId(),item.relatedEntityType(),item.relatedEntityId(),
                        item.coachingPeriodId(),item.createdAt(),item.readAt(),chats.get(item.messageId())))
                .toList();
        return new Page(items,page,size,candidates.size()>size,unreadCount);
    }

    private record Inbox(String filter, UUID[] ids) {}

    private Inbox inbox(UUID actor, boolean unreadOnly) {
        // Resolve each distinct live authorization once. Message membership and
        // invitation eligibility are checked in SQL before counting or paging.
        record Access(UUID student, UUID trainer, UUID period, String type, UUID entity) {}
        var allowed = new java.util.HashMap<Access,Boolean>();
        var authorized = new java.util.ArrayList<UUID>();
        jdbc.query("""
                SELECT id, COALESCE(chat_student_id,source_student_id),
                       COALESCE(chat_trainer_id,source_trainer_id), coaching_period_id,
                       related_entity_type, related_entity_id
                FROM fitness.notifications WHERE recipient_user_id=? AND inbox_visible=true
                  AND (NOT ? OR read_at IS NULL)
                  AND related_entity_type <> 'SOCIAL_CONNECTION'
                  AND (related_entity_type <> 'MESSAGE' OR coaching_period_id IS NOT NULL)
                """ + SUPPORTED_NOTICE, rs -> {
            String type = rs.getString(5);
            var key = new Access(rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),
                    rs.getObject(4,UUID.class),type,"MESSAGE".equals(type) ? null : rs.getObject(6,UUID.class));
            if (allowed.computeIfAbsent(key, a -> sourceVisible(actor,a.student(),a.trainer(),a.period(),a.type(),a.entity()))) {
                authorized.add(rs.getObject(1,UUID.class));
            }
        },actor,unreadOnly);
        String filter = """
                FROM fitness.notifications WHERE recipient_user_id=? AND inbox_visible=true
                  AND (NOT ? OR read_at IS NULL) AND (
                      related_entity_type='SOCIAL_CONNECTION'
                      OR (related_entity_type='MESSAGE' AND coaching_period_id IS NULL)
                      OR id=ANY(?::uuid[]))
                """ + SUPPORTED_NOTICE + ChatPreviews.INBOX_FILTER;
        return new Inbox(filter,authorized.toArray(UUID[]::new));
    }

    @Transactional
    public int markAllRead(UUID actor, java.time.Instant through) {
        requireAccount(actor);
        var visible = inbox(actor,true);
        return jdbc.update("UPDATE fitness.notifications SET read_at=clock_timestamp() WHERE read_at IS NULL "
                + "AND recipient_user_id=? AND id IN (SELECT id " + visible.filter()
                + " AND created_at<=LEAST(?,statement_timestamp()))", actor,actor,true,visible.ids(),
                java.sql.Timestamp.from(through));
    }

    @Transactional
    public Item markRead(UUID actor, UUID id) {
        requireAccount(actor);
        List<NotificationRow> rows = jdbc.query("""
                SELECT COALESCE(chat_student_id,source_student_id),
                       COALESCE(chat_trainer_id,source_trainer_id),coaching_period_id,related_entity_type,
                       related_entity_id
                FROM fitness.notifications
                WHERE id=? AND recipient_user_id=? AND inbox_visible=true
                """ + SUPPORTED_NOTICE + " FOR UPDATE", (rs, row) -> new NotificationRow(rs.getObject(1, UUID.class),
                rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4),
                rs.getObject(5, UUID.class)), id, actor);
        if (rows.isEmpty() || !visible(actor, rows.getFirst().student(), rows.getFirst().trainer(),
                rows.getFirst().period(), rows.getFirst().entityType(), rows.getFirst().entityId())) {
            throw new ChatFailure("CHAT_NOTIFICATION_NOT_FOUND", 404);
        }
        jdbc.update("UPDATE fitness.notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE id=?", id);
        return jdbc.queryForObject("""
                SELECT id,event_type,title,body,related_entity_type,related_entity_id,
                       coaching_period_id,created_at,read_at
                FROM fitness.notifications WHERE id=?
                """, (rs, row) -> new Item(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getString(4), "MESSAGE".equals(rs.getString(5)) ? rs.getObject(6, UUID.class) : null,
                rs.getString(5), rs.getObject(6, UUID.class), rs.getObject(7, UUID.class),
                rs.getTimestamp(8).toInstant(), rs.getTimestamp(9).toInstant(),
                "MESSAGE".equals(rs.getString(5)) ? previews.notice(actor,rs.getObject(6,UUID.class),rs.getObject(7,UUID.class)) : null), id);
    }

    private boolean visible(UUID actor, UUID student, UUID trainer, UUID period, String entityType, UUID entityId) {
        if ("SOCIAL_CONNECTION".equals(entityType)) return previews.pending(actor, entityId);
        if ("MESSAGE".equals(entityType)) {
            if (previews.notice(actor, entityId, period) == null) return false;
            if (period == null) return true;
        }
        return sourceVisible(actor,student,trainer,period,entityType,entityId);
    }

    private boolean sourceVisible(UUID actor, UUID student, UUID trainer, UUID period, String entityType, UUID entityId) {
        if ("COACHING_REQUEST".equals(entityType) || "COACHING_RESUME_REQUEST".equals(entityType))
            return (actor.equals(student) || actor.equals(trainer))
                    && (actor.equals(student) || trainers.canCoach(actor))
                    && coachingNotifications.canRead(actor, entityType, entityId);
        if (actor.equals(student)) return true;
        if (!actor.equals(trainer) || period == null || !trainers.canCoach(actor)) return false;
        boolean currentPeriod = contexts.findEffectiveContext(student, false)
                .filter(context -> context.mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH
                        && period.equals(context.periodId()) && actor.equals(context.trainerId()))
                .isPresent();
        if (!currentPeriod) return false;
        DataScope scope = switch (entityType) {
            case "WORKOUT_SCHEDULE_PROPOSAL", "WORKOUT_CHANGE_PROPOSAL", "PLANNED_WORKOUT" -> DataScope.WORKOUT_PLAN;
            case "WORKOUT_ATTENTION_SIGNAL" -> DataScope.WORKOUT_HISTORY;
            case "NUTRITION_STRATEGY_PROPOSAL" -> DataScope.NUTRITION_GOAL;
            default -> null;
        };
        return scope == null || authority.evaluateCurrent(new AuthorityRequest(actor, student,
                scope, DataAccessLevel.VIEW)).allowed();
    }

    private void requireAccount(UUID actor) {
        if (accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE)
            throw new ChatFailure("CHAT_NOTIFICATION_NOT_FOUND", 404);
    }

    private static void validatePage(int page, int size) {
        if (page < 0 || size < 1 || size > 50 || (long) page * size > Integer.MAX_VALUE)
            throw new ChatFailure("VALIDATION_FAILED", 400);
    }
    private record NotificationRow(UUID student, UUID trainer, UUID period, String entityType, UUID entityId) {}
}
