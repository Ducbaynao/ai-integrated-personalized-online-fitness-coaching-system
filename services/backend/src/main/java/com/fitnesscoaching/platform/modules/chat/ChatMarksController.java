package com.fitnesscoaching.platform.modules.chat;

import java.util.List;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/chat/marks")
public class ChatMarksController {
    private final JdbcTemplate db;
    private final ChatService coaching;
    private final SocialChatService social;

    private final ApplicationEventPublisher events;

    public ChatMarksController(JdbcTemplate db, ChatService coaching, SocialChatService social,
                               ApplicationEventPublisher events) {
        this.events = events;
        this.db = db;
        this.coaching = coaching;
        this.social = social;
    }

    record MarksChanged(UUID actor) {}
    public record Change(Boolean pinned, Boolean needsReply, Boolean importOnly) {}
    public record Marks(UUID conversationId, boolean pinned, boolean needsReply) {}

    @GetMapping
    @Transactional
    public List<Marks> list(@AuthenticationPrincipal Jwt jwt) {
        UUID actor = UUID.fromString(jwt.getSubject());
        coaching.requireAccount(actor);
        return db.query("""
                SELECT m.conversation_id,m.is_pinned,m.needs_reply FROM fitness.conversation_members m
                JOIN fitness.conversations c ON c.id=m.conversation_id
                LEFT JOIN fitness.social_chat_threads t ON t.conversation_id=c.id
                LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
                WHERE m.user_id=? AND m.left_at IS NULL AND (m.is_pinned OR m.needs_reply)
                AND ((c.coaching_period_id IS NOT NULL AND c.student_id=m.user_id AND ?)
                     OR (c.trainer_id=m.user_id AND c.coaching_period_id=ANY(?))
                     OR (t.conversation_id IS NOT NULL
                """ + SocialChatService.VISIBLE + "))",
                (rs,n) -> new Marks(rs.getObject(1,UUID.class),rs.getBoolean(2),rs.getBoolean(3)),
                actor, coaching.studentProfile(actor), coaching.currentTrainerPeriods(actor).toArray(UUID[]::new));
    }

    private void checkAccess(UUID actor, UUID id) {
        if (Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM fitness.social_chat_threads WHERE conversation_id=?)", Boolean.class,id))) {
            try {
                social.member(actor,id);
            } catch (SocialChatService.Failure denied) {
                throw new ChatFailure("CHAT_CONVERSATION_NOT_FOUND",404);
            }
        } else coaching.detail(actor,id);
    }

    @PutMapping("/{id}")
    @Transactional
    public Marks update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody Change change) {
        UUID actor = UUID.fromString(jwt.getSubject());
        if (change.pinned()==null && change.needsReply()==null)
            throw new ChatFailure("CHAT_MARK_INVALID",400);
        checkAccess(actor,id);
        var sources = coaching.dialogueIds(actor,id);
        UUID[] ids = sources.isEmpty() ? new UUID[]{id} : sources.toArray(UUID[]::new);
        Marks saved = db.query("""
                UPDATE fitness.conversation_members
                SET is_pinned=CASE WHEN ? THEN coalesce(is_pinned,?) ELSE coalesce(?,is_pinned) END,
                    needs_reply=CASE WHEN ? THEN coalesce(needs_reply,?) ELSE coalesce(?,needs_reply) END
                WHERE conversation_id=ANY(?) AND user_id=? AND left_at IS NULL
                RETURNING is_pinned,needs_reply
                """, (rs,n) -> new Marks(id,rs.getBoolean(1),rs.getBoolean(2)),
                Boolean.TRUE.equals(change.importOnly()),change.pinned(),change.pinned(),
                Boolean.TRUE.equals(change.importOnly()),change.needsReply(),change.needsReply(),ids,actor)
                .stream().findFirst().orElseThrow(() -> new ChatFailure("CHAT_CONVERSATION_NOT_FOUND",404));
        events.publishEvent(new MarksChanged(actor));
        return saved;
    }
}
