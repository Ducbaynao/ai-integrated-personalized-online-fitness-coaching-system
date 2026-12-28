package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.notification.ChatNotificationWriter;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerCoachingEligibilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.SocialIdentityQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutChatResourceQuery;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.AppointmentChatResourceQuery;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class ChatService implements ChatOwnedExportQuery {
    private final JdbcTemplate jdbc;
    private final SocialIdentityQuery identities;
    private final CurrentCoachingContextQuery contexts;
    private final UserAccountStatusQuery accounts;
    private final StudentCapabilityQuery students;
    private final TrainerCoachingEligibilityQuery trainers;
    private final ChatNotificationWriter notifications;
    private final ApplicationEventPublisher events;
    private final ClamdAttachmentScanner scanner;
    private final ChatObjectStorage storage;
    private final WorkoutChatResourceQuery workoutResources;
    private final AppointmentChatResourceQuery appointmentResources;

    public ChatService(SocialIdentityQuery identities, JdbcTemplate jdbc, CurrentCoachingContextQuery contexts, UserAccountStatusQuery accounts,
                       StudentCapabilityQuery students, TrainerCoachingEligibilityQuery trainers,
                       ChatNotificationWriter notifications, ApplicationEventPublisher events,
                       ClamdAttachmentScanner scanner, ChatObjectStorage storage,
                       WorkoutChatResourceQuery workoutResources, AppointmentChatResourceQuery appointmentResources) {
        this.identities = identities;
        this.jdbc = jdbc; this.contexts = contexts; this.accounts = accounts; this.students = students;
        this.trainers = trainers; this.notifications = notifications; this.events = events;
        this.scanner = scanner; this.storage = storage;
        this.workoutResources = workoutResources; this.appointmentResources = appointmentResources;
    }

    public record Conversation(UUID id, UUID coachingPeriodId, UUID studentId, UUID trainerId,
                               Instant createdAt, Instant updatedAt, boolean sendAllowed, String counterpartyName, boolean counterpartyCanCoach,
                               String lastMessage, Instant lastMessageAt, int unread) {
        Conversation(UUID id, UUID period, UUID student, UUID trainer, Instant created, Instant updated, boolean allowed) {
            this(id, period, student, trainer, created, updated, allowed, null, false, null, null, 0);
        }
    }
    public record Message(UUID id, UUID conversationId, UUID senderId, String body, String status,
                          Instant sentAt, Instant deliveredAt, Instant readAt,
                          UUID attachmentId, String attachmentName, String attachmentContentType,
                          Long attachmentSize, String linkedResourceType, UUID linkedResourceId,
                          UUID linkedResourceParentId, boolean linkedResourceAvailable, String contentKind, boolean revoked, boolean receiptAllowed, UUID replyToMessageId) {}
    public record LinkedResource(String type, UUID resourceId, UUID parentId) {}
    public record Page<T>(List<T> items, int page, int size, boolean hasMore, String nextCursor) {
        public Page(List<T> items, int page, int size, boolean hasMore) {
            this(items, page, size, hasMore, null);
        }
    }
    public record Changed(UUID studentId, UUID trainerId, UUID periodId, UUID conversationId) {}
    private record Receipt(String hash, UUID messageId) {}

    @Transactional
    public Conversation openCurrent(UUID actor, UUID student, UUID expectedPeriod) {
        var context=current(student,true);
        if (!actor.equals(student) && !actor.equals(context.trainerId())) throw fail("CHAT_CONVERSATION_NOT_FOUND",404);
        requireParticipant(actor,student,context.trainerId());
        if (!context.periodId().equals(expectedPeriod)) throw fail("CHAT_CONTEXT_CHANGED",409);
        return withSendAllowed(actor,ensureConversation(context.periodId(),context.relationshipId(),student,context.trainerId(),actor));
    }

    @Transactional
    public Message send(UUID actor, UUID student, String body, UUID commandKey) {
        return send(actor, student, body, commandKey, null);
    }

    @Transactional
    public Message send(UUID actor, UUID student, String body, UUID commandKey, UUID expectedCoachingPeriodId) {
        return sendContent(actor, student, body, commandKey, expectedCoachingPeriodId, null);
    }

    @Transactional
    public Message send(UUID actor, UUID student, String body, UUID commandKey, UUID expectedCoachingPeriodId, UUID replyToMessageId) {
        return sendContent(actor, student, body, commandKey, expectedCoachingPeriodId, null, replyToMessageId);
    }

    Message sendContent(UUID actor, UUID student, String body, UUID commandKey, UUID expectedCoachingPeriodId, String fingerprint) {
        return sendContent(actor, student, body, commandKey, expectedCoachingPeriodId, fingerprint, null);
    }

    private Message sendContent(UUID actor, UUID student, String body, UUID commandKey, UUID expectedCoachingPeriodId,
                                String fingerprint, UUID replyToMessageId) {
        if (commandKey == null || body == null || body.isBlank() || body.length() > 4000)
            throw fail("VALIDATION_FAILED", 400);
        String content = body.strip();
        if (content.isEmpty()) throw fail("VALIDATION_FAILED", 400);
        // Period SHARE lock serializes against B03's period closure without altering its lifecycle.
        var context = current(student, true);
        if (!actor.equals(student) && !actor.equals(context.trainerId())) throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
        requireParticipant(actor, student, context.trainerId());
        // The period SHARE lock above also serializes this guard with period closure.
        if (expectedCoachingPeriodId != null && !expectedCoachingPeriodId.equals(context.periodId()))
            throw fail("CHAT_CONTEXT_CHANGED", 409);
        String payload = fingerprint == null ? student + ":" + body : "CONTENT:" + student + ":" + fingerprint;
        String hash = contextHash(replyToMessageId == null ? payload : "REPLY:" + replyToMessageId + ":" + payload, expectedCoachingPeriodId);
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))",
                actor + ":" + commandKey);
        List<Receipt> receipts = jdbc.query("""
                SELECT payload_hash,message_id FROM fitness.chat_command_receipts
                WHERE actor_id=? AND command_key=?
                """, (rs, row) -> new Receipt(rs.getString(1), rs.getObject(2, UUID.class)), actor, commandKey);
        if (!receipts.isEmpty()) {
            if (!hash.equals(receipts.getFirst().hash())) throw fail("CHAT_IDEMPOTENCY_CONFLICT", 409);
            Message prior = message(receipts.getFirst().messageId());
            if (!context.periodId().equals(conversationById(prior.conversationId()).coachingPeriodId()))
                throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
            return prior;
        }
        Conversation conversation = ensureConversation(context.periodId(), context.relationshipId(), student,
                context.trainerId(), actor);
        if (!ChatReplies.available(jdbc, conversation.id(), replyToMessageId)
                && (expectedCoachingPeriodId==null || dialogueIds(actor,conversation.id()).stream()
                    .noneMatch(id->ChatReplies.available(jdbc,id,replyToMessageId))))
            throw fail("CHAT_REPLY_NOT_AVAILABLE", 409);
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type,body,status,reply_to_message_id)
                VALUES (?,?,?,'TEXT',?,'SENT',?)
                """, id, conversation.id(), actor, content, replyToMessageId);
        jdbc.update("UPDATE fitness.conversations SET updated_at=clock_timestamp() WHERE id=?", conversation.id());
        UUID recipient = actor.equals(student) ? context.trainerId() : student;
        jdbc.update("""
                INSERT INTO fitness.message_read_receipts(message_id,user_id) VALUES (?,?)
                """, id, recipient);
        jdbc.update("""
                INSERT INTO fitness.chat_command_receipts(actor_id,command_key,payload_hash,message_id)
                VALUES (?,?,?,?)
                """, actor, commandKey, hash, id);
        notifications.messageCommitted(recipient, id, context.periodId(), student, context.trainerId());
        events.publishEvent(new Changed(student, context.trainerId(), context.periodId(), conversation.id()));
        return message(id);
    }

    @Transactional
    public Message sendLinked(UUID actor, UUID student, String type, UUID resourceId,
                              UUID parentId, UUID commandKey) {
        return sendLinked(actor, student, type, resourceId, parentId, commandKey, null);
    }

    @Transactional
    public Message sendLinked(UUID actor, UUID student, String type, UUID resourceId,
                              UUID parentId, UUID commandKey, UUID expectedCoachingPeriodId) {
        if (commandKey == null || resourceId == null || !validLinkedShape(type, parentId))
            throw fail("VALIDATION_FAILED", 400);
        var context = current(student, true);
        if (!actor.equals(student) && !actor.equals(context.trainerId()))
            throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
        requireParticipant(actor, student, context.trainerId());
        // The period SHARE lock above also serializes this guard with period closure.
        if (expectedCoachingPeriodId != null && !expectedCoachingPeriodId.equals(context.periodId()))
            throw fail("CHAT_CONTEXT_CHANGED", 409);
        if (!canReadLinked(actor, student, context.periodId(), type, resourceId, parentId)
                || !canReadLinked(actor.equals(student) ? context.trainerId() : student,
                    student, context.periodId(), type, resourceId, parentId))
            throw fail("CHAT_LINK_NOT_FOUND", 404);
        String receiptHash = contextHash(student + ":LINK:" + type + ":" + resourceId + ":" + parentId, expectedCoachingPeriodId);
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", actor + ":" + commandKey);
        List<Receipt> receipts = jdbc.query("SELECT payload_hash,message_id FROM fitness.chat_command_receipts "
                + "WHERE actor_id=? AND command_key=?",
                (rs, row) -> new Receipt(rs.getString(1), rs.getObject(2, UUID.class)), actor, commandKey);
        if (!receipts.isEmpty()) {
            if (!receiptHash.equals(receipts.getFirst().hash())) throw fail("CHAT_IDEMPOTENCY_CONFLICT", 409);
            Message prior = message(receipts.getFirst().messageId());
            if (!context.periodId().equals(conversationById(prior.conversationId()).coachingPeriodId()))
                throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
            return visibleMessage(actor, student, context.periodId(), prior);
        }
        Conversation conversation = ensureConversation(context.periodId(), context.relationshipId(), student,
                context.trainerId(), actor);
        UUID id = UUID.randomUUID();
        String messageType = "WORKOUT_PLAN_VERSION".equals(type) ? "WORKOUT_SHARE" : "SCHEDULE_SHARE";
        String label = switch (type) {
            case "WORKOUT_PLAN_VERSION" -> "Phiên bản kế hoạch tập";
            case "PLANNED_WORKOUT" -> "Buổi tập đã lên lịch";
            default -> "Lịch hẹn huấn luyện";
        };
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type,body,status,
                  shared_entity_type,shared_entity_id,shared_parent_id)
                VALUES (?,?,?,?::fitness.message_type,?,'SENT',?,?,?)
                """, id, conversation.id(), actor, messageType, label, type, resourceId, parentId);
        jdbc.update("UPDATE fitness.conversations SET updated_at=clock_timestamp() WHERE id=?", conversation.id());
        UUID recipient = actor.equals(student) ? context.trainerId() : student;
        jdbc.update("INSERT INTO fitness.message_read_receipts(message_id,user_id) VALUES (?,?)", id, recipient);
        jdbc.update("INSERT INTO fitness.chat_command_receipts(actor_id,command_key,payload_hash,message_id) "
                + "VALUES (?,?,?,?)", actor, commandKey, receiptHash, id);
        notifications.messageCommitted(recipient, id, context.periodId(), student, context.trainerId());
        events.publishEvent(new Changed(student, context.trainerId(), context.periodId(), conversation.id()));
        return visibleMessage(actor, student, context.periodId(), message(id));
    }

    // Source-owner reads acquire Coaching authority's FOR SHARE lock.
    @Transactional
    public LinkedResource openLinked(UUID actor, UUID messageId) {
        requireAccount(actor);
        Message row = message(messageId);
        Conversation conversation = detail(actor, row.conversationId());
        if (row.linkedResourceType() == null || row.linkedResourceId() == null
                || !linkedAvailable(actor, conversation.studentId(), conversation, row))
            throw fail("CHAT_LINK_NOT_FOUND", 404);
        return new LinkedResource(row.linkedResourceType(), row.linkedResourceId(), row.linkedResourceParentId());
    }

    private static boolean validLinkedShape(String type, UUID parentId) {
        return switch (type == null ? "" : type) {
            case "WORKOUT_PLAN_VERSION" -> parentId != null;
            case "PLANNED_WORKOUT", "APPOINTMENT" -> parentId == null;
            default -> false;
        };
    }

    private boolean canReadLinked(UUID actor, UUID student, UUID period, String type, UUID id, UUID parentId) {
        return switch (type == null ? "" : type) {
            case "WORKOUT_PLAN_VERSION" -> workoutResources.canReadPublishedVersion(actor, student, period, parentId, id);
            case "PLANNED_WORKOUT" -> workoutResources.canReadOccurrence(actor, student, period, id);
            case "APPOINTMENT" -> appointmentResources.canRead(actor, student, period, id);
            default -> false;
        };
    }

    private Message visibleMessage(UUID actor, UUID student, UUID period, Message raw) {
        return visibleMessage(actor, student, period, raw, null, null);
    }

    private Message visibleMessage(UUID actor, UUID student, UUID period, Message raw,
                                   Conversation preloadedConversation, Boolean precomputedSendAllowed) {
        if (raw.linkedResourceType() == null) return raw;
        Conversation conversation = preloadedConversation != null ? preloadedConversation : conversationById(raw.conversationId());
        boolean sendAllowed = precomputedSendAllowed != null ? precomputedSendAllowed : withSendAllowed(actor, conversation).sendAllowed();
        boolean available = raw.linkedResourceId() != null && period.equals(conversation.coachingPeriodId())
                && sendAllowed && linkedRecipientsCanRead(actor, student, conversation, raw);
        return new Message(raw.id(), raw.conversationId(), raw.senderId(), raw.body(), raw.status(), raw.sentAt(),
                raw.deliveredAt(), raw.readAt(), raw.attachmentId(), raw.attachmentName(),
                raw.attachmentContentType(), raw.attachmentSize(), raw.linkedResourceType(),
                available ? raw.linkedResourceId() : null,
                available ? raw.linkedResourceParentId() : null, available, raw.contentKind(), raw.revoked(), raw.receiptAllowed(), raw.replyToMessageId());
    }

    private boolean linkedAvailable(UUID actor, UUID student, Conversation conversation, Message raw) {
        if (!withSendAllowed(actor, conversation).sendAllowed()) return false;
        return linkedRecipientsCanRead(actor, student, conversation, raw);
    }

    private boolean linkedRecipientsCanRead(UUID actor, UUID student, Conversation conversation, Message raw) {
        UUID recipient = actor.equals(student) ? conversation.trainerId() : student;
        return canReadLinked(actor, student, conversation.coachingPeriodId(), raw.linkedResourceType(),
                    raw.linkedResourceId(), raw.linkedResourceParentId())
                && canReadLinked(recipient, student, conversation.coachingPeriodId(), raw.linkedResourceType(),
                    raw.linkedResourceId(), raw.linkedResourceParentId());
    }

    @Transactional
    public Message sendAttachment(UUID actor, UUID student, String filename, String declaredType,
                                  byte[] bytes, UUID commandKey) {
        return sendAttachment(actor, student, filename, declaredType, bytes, commandKey, null);
    }

    @Transactional
    public Message sendAttachment(UUID actor, UUID student, String filename, String declaredType,
                                  byte[] bytes, UUID commandKey, UUID expectedCoachingPeriodId) {
        if (commandKey == null || filename == null || filename.isBlank() || filename.length() > 255
                || filename.indexOf('/') >= 0 || filename.indexOf('\\') >= 0
                || filename.chars().anyMatch(c -> c < 32)) throw fail("VALIDATION_FAILED", 400);
        String contentType = ChatAttachmentPolicy.verifiedType(bytes, declaredType);
        var context = current(student, true);
        if (!actor.equals(student) && !actor.equals(context.trainerId()))
            throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
        requireParticipant(actor, student, context.trainerId());
        // The period SHARE lock above also serializes this guard with period closure.
        if (expectedCoachingPeriodId != null && !expectedCoachingPeriodId.equals(context.periodId()))
            throw fail("CHAT_CONTEXT_CHANGED", 409);
        String checksum = hashBytes(bytes);
        String receiptHash = contextHash(student + ":ATTACHMENT:" + filename + ":" + contentType + ":" + checksum, expectedCoachingPeriodId);
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", actor + ":" + commandKey);
        List<Receipt> receipts = jdbc.query("SELECT payload_hash,message_id FROM fitness.chat_command_receipts "
                + "WHERE actor_id=? AND command_key=?",
                (rs, row) -> new Receipt(rs.getString(1), rs.getObject(2, UUID.class)), actor, commandKey);
        if (!receipts.isEmpty()) {
            if (!receiptHash.equals(receipts.getFirst().hash())) throw fail("CHAT_IDEMPOTENCY_CONFLICT", 409);
            Message prior = message(receipts.getFirst().messageId());
            if (!context.periodId().equals(conversationById(prior.conversationId()).coachingPeriodId()))
                throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
            return prior;
        }
        scanner.requireClean(bytes); // No object is stored or message committed if scanning fails.
        UUID messageId = UUID.randomUUID();
        UUID mediaId = UUID.randomUUID();
        String objectKey = "chat/" + context.periodId() + "/" + messageId + "/" + mediaId;
        storage.put(objectKey, bytes, contentType);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) storage.delete(objectKey);
            }
        });
        Conversation conversation = ensureConversation(context.periodId(), context.relationshipId(), student,
                context.trainerId(), actor);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    original_filename,content_type,size_bytes,checksum_sha256,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3',?,?,?,?,?,?, 'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, mediaId, actor, storage.bucket(), objectKey, filename, contentType, bytes.length, checksum);
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type,status)
                VALUES (?,?,?,?::fitness.message_type,'SENT')
                """, messageId, conversation.id(), actor, contentType.startsWith("image/") ? "IMAGE" : "FILE");
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", messageId, mediaId);
        jdbc.update("UPDATE fitness.conversations SET updated_at=clock_timestamp() WHERE id=?", conversation.id());
        UUID recipient = actor.equals(student) ? context.trainerId() : student;
        jdbc.update("INSERT INTO fitness.message_read_receipts(message_id,user_id) VALUES (?,?)", messageId, recipient);
        jdbc.update("INSERT INTO fitness.chat_command_receipts(actor_id,command_key,payload_hash,message_id) VALUES (?,?,?,?)",
                actor, commandKey, receiptHash, messageId);
        notifications.messageCommitted(recipient, messageId, context.periodId(), student, context.trainerId());
        events.publishEvent(new Changed(student, context.trainerId(), context.periodId(), conversation.id()));
        return message(messageId);
    }

    @Transactional(readOnly = true)
    public AttachmentContent download(UUID actor, UUID attachmentId) {
        requireAccount(actor);
        var rows = jdbc.query("""
                SELECT m.conversation_id,mf.object_key,mf.content_type,mf.original_filename,mf.size_bytes
                FROM fitness.message_attachments ma
                JOIN fitness.messages m ON m.id=ma.message_id
                JOIN fitness.media_files mf ON mf.id=ma.media_id
                WHERE ma.id=? AND m.content_kind IS NULL AND mf.scan_status='CLEAN' AND mf.deleted_at IS NULL
                  AND mf.storage_provider='S3' AND mf.visibility='PRIVATE'
                """, (rs, row) -> new AttachmentRow(rs.getObject(1, UUID.class), rs.getString(2),
                rs.getString(3), rs.getString(4), rs.getLong(5)), attachmentId);
        if (rows.isEmpty()) throw fail("CHAT_ATTACHMENT_NOT_FOUND", 404);
        AttachmentRow row = rows.getFirst();
        try { detail(actor, row.conversationId()); }
        catch (ChatFailure concealed) { throw fail("CHAT_ATTACHMENT_NOT_FOUND", 404); }
        byte[] bytes = storage.get(row.objectKey());
        if (bytes.length != row.sizeBytes() || bytes.length > ChatAttachmentPolicy.MAX_BYTES)
            throw fail("CHAT_ATTACHMENT_STORAGE_UNAVAILABLE", 503);
        return new AttachmentContent(bytes, row.contentType(), row.filename());
    }

    public record AttachmentContent(byte[] bytes, String contentType, String filename) {}
    private record AttachmentRow(UUID conversationId, String objectKey, String contentType,
                                 String filename, long sizeBytes) {}

    @Override
    @Transactional(readOnly = true)
    public List<OwnMessage> ownMessages(UUID actor) {
        requireAccount(actor);
        return jdbc.query("""
                SELECT m.id,m.conversation_id,m.body,m.sent_at,
                       CASE WHEN mf.id IS NOT NULL THEN ma.id END,mf.original_filename,mf.content_type
                FROM fitness.messages m
                JOIN fitness.conversations c ON c.id=m.conversation_id
                LEFT JOIN fitness.message_attachments ma ON ma.message_id=m.id
                LEFT JOIN fitness.media_files mf ON mf.id=ma.media_id AND mf.deleted_at IS NULL
                WHERE m.sender_id=? AND c.coaching_period_id IS NOT NULL
                ORDER BY m.sent_at,m.id
                """, (rs, row) -> new OwnMessage(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getString(3), rs.getTimestamp(4).toInstant(), rs.getObject(5, UUID.class),
                rs.getString(6), rs.getString(7)), actor).stream()
                .filter(message -> {
                    try { detail(actor, message.conversationId()); return true; }
                    catch (ChatFailure concealed) { return false; }
                }).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public void requireOwnMessageReadable(UUID actor, UUID messageId) {
        requireAccount(actor);
        List<UUID> conversations = jdbc.query("""
                SELECT conversation_id FROM fitness.messages WHERE id=? AND sender_id=?
                """, (rs, row) -> rs.getObject(1, UUID.class), messageId, actor);
        if (conversations.isEmpty()) throw fail("CHAT_MESSAGE_NOT_FOUND", 404);
        detail(actor, conversations.getFirst());
    }

    @Override
    @Transactional(readOnly = true)
    public AttachmentContent ownAttachment(UUID actor, UUID attachmentId) {
        requireAccount(actor);
        boolean sentByActor = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.message_attachments ma
                  JOIN fitness.messages m ON m.id=ma.message_id
                  WHERE ma.id=? AND m.sender_id=?)
                """, Boolean.class, attachmentId, actor));
        if (!sentByActor) throw fail("CHAT_ATTACHMENT_NOT_FOUND", 404);
        return download(actor, attachmentId);
    }

    @Transactional(readOnly = true)
    public Page<Conversation> conversations(UUID actor, int page, int size) {
        return conversations(actor, page, size, null);
    }

    @Transactional(readOnly = true)
    public Page<Conversation> conversations(UUID actor, int page, int size, String cursor) {
        validatePage(page, size);
        TimestampUuidCursor parsedCursor = parseTimestampUuidCursor(cursor, null);
        requireAccount(actor);

        boolean actorIsStudent = students.hasProfile(actor);
        boolean actorIsTrainer = trainers.canCoach(actor);
        if (!actorIsStudent && !actorIsTrainer) {
            return new Page<>(List.of(), page, size, false, null);
        }

        List<UUID> trainerPeriods = actorIsTrainer
                ? contexts.findCurrentHumanCoachPeriodIdsForTrainer(actor)
                : List.of();
        boolean includeTrainer = actorIsTrainer && !trainerPeriods.isEmpty();
        if (!actorIsStudent && !includeTrainer) {
            return new Page<>(List.of(), page, size, false, null);
        }

        List<Conversation> rawPage = queryVisibleConversationsPage(
                actor, actorIsStudent, includeTrainer, trainerPeriods, parsedCursor, page, size + 1);
        boolean more = rawPage.size() > size;
        List<Conversation> pageRows = more ? rawPage.subList(0, size) : rawPage;
        List<Conversation> enriched = enrichConversationsBatch(actor, pageRows);
        String nextCursor = more && !enriched.isEmpty()
                ? enriched.getLast().updatedAt() + "|" + enriched.getLast().id()
                : null;
        return new Page<>(enriched, page, size, more, nextCursor);
    }

    @Transactional(readOnly = true)
    public Conversation detail(UUID actor, UUID id) {
        requireAccount(actor);
        Conversation row = conversationById(id);
        if (!visible(actor, row)) throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
        return withSendAllowed(actor, row);
    }

    // Linked message availability rechecks source authority under FOR SHARE.
    @Transactional
    public Page<Message> messages(UUID actor, UUID conversationId, int page, int size) {
        return messages(actor, conversationId, page, size, null);
    }

    @Transactional
    public Page<Message> messages(UUID actor, UUID conversationId, int page, int size, String cursor) {
        detail(actor,conversationId);
        return readMessages(actor,conversationId,page,size,cursor,new UUID[]{conversationId});
    }

    // A direct dialogue is identified by its participants. Source ids stay intact for
    // consent, attachments, receipts and older notification links.
    record Source(UUID id, UUID peer, UUID period, boolean current, boolean social) {}
    public record Dialogue(UUID peer, UUID id, UUID socialId, List<UUID> sources,
                           String lastMessage, Instant lastMessageAt, int unread) {}
    public record Timeline(List<Message> items, int page, int size, boolean hasMore, String nextCursor, UUID socialId) {}

    private List<Source> sources(UUID actor, UUID anchor) {
        requireAccount(actor);
        UUID[] periods = currentTrainerPeriods(actor).toArray(UUID[]::new);
        return jdbc.query("""
            WITH allowed AS (
              SELECT c.id, c.coaching_period_id AS period,
                CASE WHEN c.student_id=m.user_id THEN c.trainer_id WHEN c.trainer_id=m.user_id THEN c.student_id
                     WHEN sc.user_low=m.user_id THEN sc.user_high ELSE sc.user_low END AS peer,
                c.coaching_period_id=ANY(?) AS current_period, c.updated_at
              FROM fitness.conversation_members m JOIN fitness.conversations c ON c.id=m.conversation_id
              LEFT JOIN fitness.social_chat_threads t ON t.conversation_id=c.id AND t.kind='DIRECT'
              LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
              WHERE m.user_id=? AND m.left_at IS NULL AND (
                 (c.coaching_period_id IS NOT NULL AND ((c.student_id=m.user_id AND ?) OR
                   (c.trainer_id=m.user_id AND c.coaching_period_id=ANY(?))))
                 OR (t.kind='DIRECT' AND m.user_id IN (sc.user_low,sc.user_high) AND
                     (sc.status='ACCEPTED' OR (sc.status='BLOCKED' AND sc.blocked_as_friends))))
            )
            SELECT id,peer,period,current_period FROM allowed
            WHERE (?::uuid IS NULL OR peer=(SELECT peer FROM allowed WHERE id=?))
            ORDER BY updated_at DESC,id DESC
            """, (r,n)->new Source(r.getObject(1,UUID.class),r.getObject(2,UUID.class),
                 r.getObject(3,UUID.class),r.getBoolean(4),r.getObject(3)==null),
            periods,actor,studentProfile(actor),periods,anchor,anchor);
    }

    List<UUID> dialogueIds(UUID actor,UUID anchor) {
        return sources(actor,anchor).stream().map(Source::id).toList();
    }

    @Transactional(readOnly=true)
    public List<Dialogue> dialogues(UUID actor) {
        var sources = sources(actor,null);
        var summaries = ChatPreviews.summaries(jdbc,actor,sources.stream().map(Source::id).toList());
        UUID current = studentProfile(actor) ? contexts.findEffectiveContext(actor,false)
                .map(c -> c.periodId()).orElse(null) : null;
        var groups = new java.util.LinkedHashMap<UUID,List<Source>>();
        for (var s:sources) groups.computeIfAbsent(s.peer(), k->new ArrayList<>()).add(s);
        List<Dialogue> result = new ArrayList<>();
        groups.forEach((peer,parts)->{
            var social = parts.stream().filter(Source::social).findFirst().orElse(null);
            var preferred = parts.stream().filter(s->s.current() || current!=null && current.equals(s.period()))
                    .findFirst().orElse(social!=null ? social : parts.getFirst());
            var ids = parts.stream().map(Source::id).toList();
            var previews = ids.stream().filter(summaries::containsKey).map(summaries::get).toList();
            var latest = previews.stream().max(java.util.Comparator.comparing(ChatPreviews.Summary::sentAt))
                    .orElse(ChatPreviews.EMPTY);
            result.add(new Dialogue(peer,preferred.id(),social==null?null:social.id(),ids,latest.text(),latest.sentAt(),
                    previews.stream().mapToInt(ChatPreviews.Summary::unread).sum()));
        });
        result.sort(java.util.Comparator.comparing(Dialogue::lastMessageAt,
                java.util.Comparator.nullsLast(java.util.Comparator.reverseOrder())));
        return result;
    }

    @Transactional
    public Timeline timeline(UUID actor, UUID anchor, int page, int size, String cursor) {
        var parts = sources(actor,anchor);
        if(parts.isEmpty()) throw fail("CHAT_CONVERSATION_NOT_FOUND",404);
        var social = parts.stream().filter(Source::social).map(Source::id).findFirst().orElse(null);
        var result = readMessages(actor,anchor,page,size,cursor,parts.stream().map(Source::id).toArray(UUID[]::new));
        return new Timeline(result.items(),page,size,result.hasMore(),result.nextCursor(),social);
    }

    private Page<Message> readMessages(UUID actor,UUID conversationId,int page,int size,String cursor,UUID[] sources) {
        validatePage(page,size);
        TimestampUuidCursor parsedCursor=parseTimestampUuidCursor(cursor,conversationId);
        String baseSelect = """
                SELECT m.id,m.conversation_id,m.sender_id,m.body,m.status::text,m.sent_at,
                       r.delivered_at,r.read_at,CASE WHEN mf.id IS NOT NULL THEN ma.id END,
                       mf.original_filename,mf.content_type,mf.size_bytes,
                       m.shared_entity_type,m.shared_entity_id,m.shared_parent_id,m.content_kind,m.content_revoked_at,
                       COALESCE(r.user_id=? AND m.sender_id IS DISTINCT FROM r.user_id, false) AS receipt_allowed, m.reply_to_message_id
                FROM fitness.messages m
                LEFT JOIN fitness.message_read_receipts r ON r.message_id=m.id
                LEFT JOIN fitness.message_attachments ma ON ma.message_id=m.id
                LEFT JOIN fitness.media_files mf ON mf.id=ma.media_id AND mf.deleted_at IS NULL
                WHERE m.conversation_id=ANY(?) AND (m.deleted_at IS NULL OR EXISTS (SELECT FROM fitness.conversations c WHERE c.id=m.conversation_id AND c.coaching_period_id IS NOT NULL))
                """;
        List<Message> rows = parsedCursor != null
                ? jdbc.query(baseSelect + " AND (m.sent_at,m.id)<(?,?) ORDER BY m.sent_at DESC,m.id DESC LIMIT ?",
                        (rs, row) -> mapMessage(rs),
                        actor, sources, java.sql.Timestamp.from(parsedCursor.timestamp()), parsedCursor.id(), size + 1)
                : jdbc.query(baseSelect + " ORDER BY m.sent_at DESC,m.id DESC LIMIT ? OFFSET ?",
                        (rs, row) -> mapMessage(rs),
                        actor, sources, size + 1, (long) page * size);

        boolean more = rows.size() > size;
        List<Message> taken = more ? rows.subList(0, size) : rows;
        Map<UUID,Conversation> links = new HashMap<>();
        var visible = taken.stream().map(row -> {
            if (row.linkedResourceType()==null) return row;
            var source = links.computeIfAbsent(row.conversationId(),id->detail(actor,id));
            return visibleMessage(actor,source.studentId(),source.coachingPeriodId(),row,source,source.sendAllowed());
        }).toList();
        String nextCursor = more && !visible.isEmpty()
                ? conversationId + "|" + visible.getLast().sentAt() + "|" + visible.getLast().id()
                : null;
        return new Page<>(visible, page, size, more, nextCursor);
    }

    @Transactional
    public Message acknowledge(UUID actor, UUID messageId, String kind) {
        if (!"DELIVERED".equals(kind) && !"READ".equals(kind)) throw fail("VALIDATION_FAILED", 400);
        requireAccount(actor);
        Message before = message(messageId);
        Conversation conversation;
        try { conversation = detail(actor, before.conversationId()); }
        catch (ChatFailure concealed) { throw fail("CHAT_MESSAGE_NOT_FOUND", 404); }
        if (actor.equals(before.senderId())) throw fail("CHAT_MESSAGE_NOT_FOUND", 404);
        if (!actor.equals(conversation.studentId()) && !actor.equals(conversation.trainerId()))
            throw fail("CHAT_MESSAGE_NOT_FOUND", 404);
        int changed = jdbc.update("""
                UPDATE fitness.message_read_receipts SET delivered_at=COALESCE(delivered_at,clock_timestamp()),
                  read_at=CASE WHEN ?='READ' THEN COALESCE(read_at,clock_timestamp()) ELSE read_at END
                WHERE message_id=? AND user_id=?
                """, kind, messageId, actor);
        if (changed != 1) throw fail("CHAT_MESSAGE_NOT_FOUND", 404);
        jdbc.update("""
                UPDATE fitness.messages SET status=CASE WHEN ?='READ' THEN 'READ'::fitness.message_status
                  WHEN status='SENT' THEN 'DELIVERED'::fitness.message_status ELSE status END
                WHERE id=?
                """, kind, messageId);
        events.publishEvent(new Changed(conversation.studentId(), conversation.trainerId(),
                conversation.coachingPeriodId(), conversation.id()));
        return visibleMessage(actor, conversation.studentId(), conversation.coachingPeriodId(), message(messageId));
    }

    private CurrentCoachingContextQuery.CurrentCoachingContext current(UUID student, boolean lock) {
        return contexts.findEffectiveContext(student, lock)
                .filter(context -> context.mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH
                        && context.periodId() != null && context.trainerId() != null
                        && context.relationshipId() != null)
                .orElseThrow(() -> fail("CHAT_CONVERSATION_NOT_FOUND", 404));
    }

    private boolean visible(UUID actor, Conversation row) {
        if (actor.equals(row.studentId())) return students.hasProfile(actor);
        if (!actor.equals(row.trainerId()) || !trainers.canCoach(actor)) return false;
        return contexts.findEffectiveContext(row.studentId(), false)
                .filter(context -> context.mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH
                        && actor.equals(context.trainerId()) && row.coachingPeriodId().equals(context.periodId()))
                .isPresent();
    }

    private Conversation withSendAllowed(UUID actor, Conversation row) {
        boolean allowed = contexts.findEffectiveContext(row.studentId(), false)
                .filter(context -> context.mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH
                        && row.coachingPeriodId().equals(context.periodId())
                        && row.trainerId().equals(context.trainerId()))
                .isPresent()
                && accounts.getAccountStatus(row.studentId()).orElse(null) == AccountStatus.ACTIVE
                && accounts.getAccountStatus(row.trainerId()).orElse(null) == AccountStatus.ACTIVE
                && students.hasProfile(row.studentId()) && trainers.canCoach(row.trainerId());
        var peer = identities.person(actor.equals(row.studentId()) ? row.trainerId() : row.studentId());
        var summary = ChatPreviews.summaries(jdbc, actor, List.of(row.id())).getOrDefault(row.id(), ChatPreviews.EMPTY);
        return new Conversation(row.id(), row.coachingPeriodId(), row.studentId(), row.trainerId(),
                row.createdAt(), row.updatedAt(), allowed, peer.displayName(), peer.canCoach(),
                summary.text(), summary.sentAt(), summary.unread());
    }

    private void requireParticipant(UUID actor, UUID student, UUID trainer) {
        requireAccount(actor);
        requireAccount(student);
        requireAccount(trainer);
        if (!students.hasProfile(student) || !trainers.canCoach(trainer))
            throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
    }

    List<UUID> currentTrainerPeriods(UUID actor) {
        return trainers.canCoach(actor) ? contexts.findCurrentHumanCoachPeriodIdsForTrainer(actor) : List.of();
    }

    boolean studentProfile(UUID actor) { return students.hasProfile(actor); }

    void requireAccount(UUID actor) {
        if (accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE)
            throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
    }

    private Conversation ensureConversation(UUID period, UUID relationship, UUID student, UUID trainer, UUID actor) {
        jdbc.update("""
                INSERT INTO fitness.conversations(conversation_type,coaching_relationship_id,
                  coaching_period_id,student_id,trainer_id,created_by)
                VALUES ('DIRECT_COACHING',?,?,?,?,?)
                ON CONFLICT (coaching_period_id) WHERE coaching_period_id IS NOT NULL DO NOTHING
                """, relationship, period, student, trainer, actor);
        Conversation result = conversation(period);
        jdbc.update("""
                INSERT INTO fitness.conversation_members(conversation_id,user_id) VALUES (?,?),(?,?)
                ON CONFLICT DO NOTHING
                """, result.id(), student, result.id(), trainer);
        return result;
    }

    private Conversation conversation(UUID period) {
        return jdbc.queryForObject("""
                SELECT id,coaching_period_id,student_id,trainer_id,created_at,updated_at
                FROM fitness.conversations WHERE coaching_period_id=?
                """, (rs, row) -> new Conversation(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getObject(4, UUID.class),
                rs.getTimestamp(5).toInstant(), rs.getTimestamp(6).toInstant(), false), period);
    }

    private Conversation conversationById(UUID id) {
        List<Conversation> found = jdbc.query("""
                SELECT id,coaching_period_id,student_id,trainer_id,created_at,updated_at
                FROM fitness.conversations WHERE id=? AND coaching_period_id IS NOT NULL
                """, (rs, row) -> new Conversation(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getObject(4, UUID.class),
                rs.getTimestamp(5).toInstant(), rs.getTimestamp(6).toInstant(), false), id);
        if (found.isEmpty()) throw fail("CHAT_CONVERSATION_NOT_FOUND", 404);
        return found.getFirst();
    }

    private Message message(UUID id) {
        List<Message> rows = jdbc.query("""
                SELECT m.id,m.conversation_id,m.sender_id,m.body,m.status::text,m.sent_at,
                       r.delivered_at,r.read_at,CASE WHEN mf.id IS NOT NULL THEN ma.id END,
                       mf.original_filename,mf.content_type,mf.size_bytes,
                       m.shared_entity_type,m.shared_entity_id,m.shared_parent_id,m.content_kind,m.content_revoked_at, false AS receipt_allowed, m.reply_to_message_id
                FROM fitness.messages m
                LEFT JOIN fitness.message_read_receipts r ON r.message_id=m.id
                LEFT JOIN fitness.message_attachments ma ON ma.message_id=m.id
                LEFT JOIN fitness.media_files mf ON mf.id=ma.media_id AND mf.deleted_at IS NULL
                WHERE m.id=?
                """, (rs, row) -> mapMessage(rs), id);
        if (rows.isEmpty()) throw fail("CHAT_MESSAGE_NOT_FOUND", 404);
        return rows.getFirst();
    }

    private static Message mapMessage(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Message(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5),
                rs.getTimestamp(6).toInstant(), rs.getTimestamp(7) == null ? null : rs.getTimestamp(7).toInstant(),
                rs.getTimestamp(8) == null ? null : rs.getTimestamp(8).toInstant(),
                rs.getObject(9, UUID.class), rs.getString(10), rs.getString(11),
                rs.getObject(12) == null ? null : rs.getLong(12), rs.getString(13),
                rs.getObject(14, UUID.class), rs.getObject(15, UUID.class), rs.getString(13) != null, rs.getString(16), rs.getTimestamp(17) != null, rs.getBoolean("receipt_allowed"),rs.getObject("reply_to_message_id", UUID.class));
    }

    private static void validatePage(int page, int size) {
        if (page < 0 || size < 1 || size > 50 || (long) page * size > Integer.MAX_VALUE)
            throw fail("VALIDATION_FAILED", 400);
    }

    private record TimestampUuidCursor(Instant timestamp, UUID id) {}

    private static TimestampUuidCursor parseTimestampUuidCursor(String cursor, UUID expectedConversationId) {
        if (cursor == null || cursor.isBlank()) {
            return null;
        }
        String[] parts = cursor.split("\\|", -1);
        try {
            if (expectedConversationId == null) {
                if (parts.length != 2) throw fail("VALIDATION_FAILED", 400);
                return new TimestampUuidCursor(Instant.parse(parts[0]), UUID.fromString(parts[1]));
            }
            if (parts.length != 3 || !expectedConversationId.equals(UUID.fromString(parts[0]))) {
                throw fail("VALIDATION_FAILED", 400);
            }
            return new TimestampUuidCursor(Instant.parse(parts[1]), UUID.fromString(parts[2]));
        } catch (ChatFailure ex) {
            throw ex;
        } catch (RuntimeException ex) {
            throw fail("VALIDATION_FAILED", 400);
        }
    }

    private List<Conversation> queryVisibleConversationsPage(
            UUID actor, boolean includeStudent, boolean includeTrainer, List<UUID> trainerPeriods,
            TimestampUuidCursor cursor, int page, int fetchLimit
    ) {
        String cursorClause = cursor != null ? " AND (updated_at, id) < (?, ?)" : "";
        String studentSql = """
                SELECT id, coaching_period_id, student_id, trainer_id, created_at, updated_at
                FROM fitness.conversations
                WHERE coaching_period_id IS NOT NULL AND student_id = ?
                """ + cursorClause;
        String trainerSql = """
                SELECT id, coaching_period_id, student_id, trainer_id, created_at, updated_at
                FROM fitness.conversations
                WHERE coaching_period_id = ANY(?) AND trainer_id = ?
                """ + cursorClause;

        List<Object> params = new ArrayList<>();
        String sql;
        if (includeStudent && includeTrainer) {
            sql = "SELECT id, coaching_period_id, student_id, trainer_id, created_at, updated_at FROM (("
                    + studentSql + " ORDER BY updated_at DESC, id DESC LIMIT ?"
                    + ") UNION ALL ("
                    + trainerSql + " ORDER BY updated_at DESC, id DESC LIMIT ?"
                    + ")) combined ORDER BY updated_at DESC, id DESC LIMIT ?";
            long branchLimit = cursor != null ? fetchLimit : (long) page * Math.max(1, fetchLimit - 1) + fetchLimit;
            params.add(actor);
            if (cursor != null) {
                params.add(java.sql.Timestamp.from(cursor.timestamp()));
                params.add(cursor.id());
            }
            params.add(branchLimit);
            params.add(trainerPeriods.toArray(UUID[]::new));
            params.add(actor);
            if (cursor != null) {
                params.add(java.sql.Timestamp.from(cursor.timestamp()));
                params.add(cursor.id());
            }
            params.add(branchLimit);
            if (cursor == null) {
                sql += " OFFSET ?";
                params.add(fetchLimit);
                params.add((long) page * (fetchLimit - 1));
            } else {
                params.add(fetchLimit);
            }
        } else if (includeStudent) {
            params.add(actor);
            if (cursor != null) {
                params.add(java.sql.Timestamp.from(cursor.timestamp()));
                params.add(cursor.id());
                sql = studentSql + " ORDER BY updated_at DESC, id DESC LIMIT ?";
                params.add(fetchLimit);
            } else {
                sql = studentSql + " ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?";
                params.add(fetchLimit);
                params.add((long) page * (fetchLimit - 1));
            }
        } else {
            params.add(trainerPeriods.toArray(UUID[]::new));
            params.add(actor);
            if (cursor != null) {
                params.add(java.sql.Timestamp.from(cursor.timestamp()));
                params.add(cursor.id());
                sql = trainerSql + " ORDER BY updated_at DESC, id DESC LIMIT ?";
                params.add(fetchLimit);
            } else {
                sql = trainerSql + " ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?";
                params.add(fetchLimit);
                params.add((long) page * (fetchLimit - 1));
            }
        }

        // Limit to the authorized page before reading message bodies or receipts.
        sql = "WITH page AS MATERIALIZED (" + sql + ") SELECT p.*, last.preview, last.sent_at, unread.n "
                + "FROM page p LEFT JOIN LATERAL (SELECT " + ChatPreviews.LABEL + """
                     AS preview, m.sent_at FROM fitness.messages m
                     WHERE m.conversation_id=p.id AND m.deleted_at IS NULL
                     ORDER BY m.sent_at DESC,m.id DESC LIMIT 1) last ON true
                   CROSS JOIN LATERAL (SELECT count(*)::int n FROM fitness.message_read_receipts r
                     JOIN fitness.messages m ON m.id=r.message_id WHERE m.conversation_id=p.id
                       AND r.user_id=? AND r.read_at IS NULL AND m.content_revoked_at IS NULL AND m.deleted_at IS NULL) unread
                   ORDER BY p.updated_at DESC,p.id DESC
                   """;
        params.add(actor);
        return jdbc.query(sql, (rs, row) -> new Conversation(
                rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getObject(4, UUID.class),
                rs.getTimestamp(5).toInstant(), rs.getTimestamp(6).toInstant(), false, null, false,
                rs.getString("preview"), rs.getTimestamp("sent_at")==null ? null : rs.getTimestamp("sent_at").toInstant(),
                rs.getInt("n")), params.toArray());
    }

    private List<Conversation> enrichConversationsBatch(UUID actor, List<Conversation> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        Set<UUID> studentIds = new LinkedHashSet<>();
        Set<UUID> trainerIds = new LinkedHashSet<>();
        Set<UUID> userIds = new LinkedHashSet<>();
        Set<UUID> peerIds = new LinkedHashSet<>();
        for (Conversation row : rows) {
            studentIds.add(row.studentId());
            trainerIds.add(row.trainerId());
            userIds.add(row.studentId());
            userIds.add(row.trainerId());
            peerIds.add(actor.equals(row.studentId()) ? row.trainerId() : row.studentId());
        }

        Map<UUID, CurrentCoachingContextQuery.CurrentCoachingContext> effectiveContexts =
                contexts.findEffectiveContexts(studentIds);
        Map<UUID, AccountStatus> accountStatuses = accounts.getAccountStatuses(userIds);
        Map<UUID, SocialIdentityQuery.Person> peers = identities.persons(peerIds);
        Set<UUID> studentsWithProfiles = students.usersWithProfiles(studentIds);
        Map<UUID, Boolean> trainerEligibilities = trainers.canCoachAll(trainerIds);

        List<Conversation> enriched = new ArrayList<>(rows.size());
        for (Conversation row : rows) {
            CurrentCoachingContextQuery.CurrentCoachingContext ctx = effectiveContexts.get(row.studentId());
            boolean periodActive = ctx != null
                    && ctx.mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH
                    && row.coachingPeriodId().equals(ctx.periodId())
                    && row.trainerId().equals(ctx.trainerId());
            boolean allowed = periodActive
                    && accountStatuses.get(row.studentId()) == AccountStatus.ACTIVE
                    && accountStatuses.get(row.trainerId()) == AccountStatus.ACTIVE
                    && studentsWithProfiles.contains(row.studentId())
                    && Boolean.TRUE.equals(trainerEligibilities.get(row.trainerId()));
            UUID peerId = actor.equals(row.studentId()) ? row.trainerId() : row.studentId();
            SocialIdentityQuery.Person peer = peers.get(peerId);
            String counterpartyName = peer != null ? peer.displayName() : "Người dùng";
            enriched.add(new Conversation(
                    row.id(), row.coachingPeriodId(), row.studentId(), row.trainerId(),
                    row.createdAt(), row.updatedAt(), allowed, counterpartyName, peer != null && peer.canCoach(),
                    row.lastMessage(), row.lastMessageAt(), row.unread()));
        }
        return List.copyOf(enriched);
    }
    private static ChatFailure fail(String code, int status) { return new ChatFailure(code, status); }
    private static String hash(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception impossible) { throw new IllegalStateException(impossible); }
    }
    private static String hashBytes(byte[] value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value)); }
        catch (Exception impossible) { throw new IllegalStateException(impossible); }
    }
    private static String contextHash(String payload, UUID expectedPeriod) {
        return hash(payload + (expectedPeriod == null ? "" : ":PERIOD:" + expectedPeriod));
    }

}
