package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.notification.InAppNotificationService;
import com.fitnesscoaching.platform.modules.notification.LifecycleNotificationWriter;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.SubProtocolCapable;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Post-commit invalidation only; bodies and read receipts are fetched over authorized REST. */
@Component
public class ChatUpdatesSocket extends TextWebSocketHandler implements SubProtocolCapable {
    @Override public java.util.List<String> getSubProtocols() { return java.util.List.of("fitness-chat.v1"); }
    private final ChatService chat;
    private final InAppNotificationService notifications;
    private final SocialChatService social;
    private final ObjectMapper mapper;
    private final Map<String, WebSocketSession> sessions = new ConcurrentHashMap<>();
    private final Map<String, UUID> subscriptions = new ConcurrentHashMap<>();
    private final Set<String> inboxSubscriptions = ConcurrentHashMap.newKeySet();
    private final Map<String, Instant> heartbeats = new ConcurrentHashMap<>();

    public ChatUpdatesSocket(ChatService chat, InAppNotificationService notifications, ObjectMapper mapper, SocialChatService social) {
        this.chat = chat; this.notifications = notifications; this.mapper = mapper; this.social = social;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void socialChanged(SocialChatService.Changed changed) {
        for (var entry : sessions.entrySet()) {
            if (!inboxSubscriptions.contains(entry.getKey())) continue;
            var session = entry.getValue();
            UUID actor = (UUID) session.getAttributes().get("actor");
            if (!session.isOpen() || !changed.recipients().contains(actor) || !social.active(actor)) continue;
            try { synchronized (session) { if (session.isOpen()) session.sendMessage(new TextMessage("{\"type\":\"SOCIAL_UPDATED\"}")); } }
            catch (IOException unavailable) { try { session.close(CloseStatus.SERVER_ERROR); } catch (IOException ignored) { } }
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void marksChanged(ChatMarksController.MarksChanged change) {
        if (!social.active(change.actor())) return;
        for (var entry : sessions.entrySet()) {
            var session = entry.getValue();
            if (!inboxSubscriptions.contains(entry.getKey())
                    || !change.actor().equals(session.getAttributes().get("actor"))) continue;
            try {
                synchronized (session) {
                    if (session.isOpen() && !expired(session, presenceNow())) {
                        session.sendMessage(new TextMessage("{\"type\":\"MARKS_UPDATED\"}"));
                    }
                }
            } catch (IOException | RuntimeException unavailable) {
                // One disconnected device must not prevent delivery to the other sessions.
                try { session.close(CloseStatus.SERVER_ERROR); } catch (IOException ignored) { }
            }
        }
    }

    @Override public void afterConnectionEstablished(WebSocketSession session) { sessions.put(session.getId(), session); }
    @Override public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session.getId()); subscriptions.remove(session.getId()); inboxSubscriptions.remove(session.getId());
        heartbeats.remove(session.getId());
    }

    Instant presenceNow() { return Instant.now(); }

    /** Online means an authenticated foreground socket with a heartbeat in the last 45 seconds. */
    private void presence(WebSocketSession viewer, UUID actor) throws IOException {
        Instant now = presenceNow();
        if (!social.active(actor) || expired(viewer, now)) throw new IllegalArgumentException();
        heartbeats.put(viewer.getId(), now);
        Set<UUID> allowed = new HashSet<>();
        social.connections(actor).stream().filter(row -> "ACCEPTED".equals(row.status()))
                .forEach(row -> allowed.add(row.person().id()));
        // Active coaching conversations already enforce the participant and period authority.
        for (var row : chat.conversations(actor, 0, 50).items()) {
            if (row.sendAllowed()) allowed.add(actor.equals(row.studentId()) ? row.trainerId() : row.studentId());
        }
        Set<UUID> online = new HashSet<>();
        for (var entry : sessions.entrySet()) {
            Instant seen = heartbeats.get(entry.getKey());
            var peer = entry.getValue();
            UUID peerActor = (UUID) peer.getAttributes().get("actor");
            if (seen != null && seen.isAfter(now.minusSeconds(45)) && peer.isOpen() && !expired(peer, now)
                    && allowed.contains(peerActor) && social.active(peerActor)) online.add(peerActor);
        }
        synchronized (viewer) {
            if (viewer.isOpen()) viewer.sendMessage(new TextMessage(mapper.writeValueAsString(
                    Map.of("type", "PRESENCE", "onlineUserIds", online))));
        }
    }

    private boolean expired(WebSocketSession session, Instant now) {
        return session.getAttributes().get("expiresAt") instanceof Instant expiry && !expiry.isAfter(now);
    }

    @Override protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        UUID actor = (UUID) session.getAttributes().get("actor");
        try {
            var json = mapper.readTree(message.getPayload());
            if ("PRESENCE".equals(json.path("type").asText())) {
                if (expired(session, presenceNow()) && social.active(actor)) {
                    heartbeats.remove(session.getId());
                    session.close(new CloseStatus(1008, "TOKEN_EXPIRED"));
                    return;
                }
                presence(session, actor);
                return;
            }
            if ("SUBSCRIBE_INBOX".equals(json.path("type").asText())) {
                chat.conversations(actor, 0, 1);
                synchronized (session) {
                    inboxSubscriptions.add(session.getId());
                    session.sendMessage(new TextMessage("{\"type\":\"SUBSCRIBED\"}"));
                }
                return;
            }
            if (!"SUBSCRIBE".equals(json.path("type").asText())) throw new IllegalArgumentException();
            UUID conversation = UUID.fromString(json.path("conversationId").asText());
            chat.detail(actor, conversation);
            subscriptions.put(session.getId(), conversation);
            session.sendMessage(new TextMessage("{\"type\":\"SUBSCRIBED\"}"));
        } catch (RuntimeException invalid) {
            heartbeats.remove(session.getId());
            subscriptions.remove(session.getId());
            inboxSubscriptions.remove(session.getId());
            session.close(CloseStatus.POLICY_VIOLATION);
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void changed(ChatService.Changed changed) {
        for (var entry : sessions.entrySet()) {
            WebSocketSession session = entry.getValue();
            if (!session.isOpen() || (!changed.conversationId().equals(subscriptions.get(entry.getKey()))
                    && !inboxSubscriptions.contains(entry.getKey()))) continue;
            UUID actor = (UUID) session.getAttributes().get("actor");
            try {
                chat.detail(actor, changed.conversationId());
                synchronized (session) {
                    if (session.isOpen()) session.sendMessage(new TextMessage("{\"type\":\"CHAT_UPDATED\",\"conversationId\":\""
                            + changed.conversationId() + "\"}"));
                }
            } catch (ChatFailure | IOException unavailable) {
                subscriptions.remove(entry.getKey());
                inboxSubscriptions.remove(entry.getKey());
                try { session.close(CloseStatus.POLICY_VIOLATION); } catch (IOException ignored) { }
            }
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void coachingChanged(com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase.Changed event) {
        sessions.forEach((id, session) -> {
            if (!inboxSubscriptions.contains(id) || !session.isOpen()) return;
            Object actor = session.getAttributes().get("actor");
            if (!event.student().equals(actor) && !event.trainer().equals(actor)) return;
            try {
                synchronized (session) {
                    if (session.isOpen()) session.sendMessage(new TextMessage("{\"type\":\"COACHING_UPDATED\"}"));
                }
            } catch (IOException ignored) {
                inboxSubscriptions.remove(id);
            }
        });
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void lifecycleChanged(LifecycleNotificationWriter.Changed changed) {
        for (var entry : sessions.entrySet()) {
            if (!inboxSubscriptions.contains(entry.getKey())) continue;
            WebSocketSession session = entry.getValue();
            UUID actor = (UUID) session.getAttributes().get("actor");
            if (!session.isOpen() || !changed.recipient().equals(actor)) continue;
            try {
                if (!notifications.canReadNotice(actor, changed.notificationId())) continue;
                synchronized (session) {
                    if (session.isOpen()) session.sendMessage(new TextMessage("{\"type\":\"INBOX_UPDATED\"}"));
                }
            } catch (RuntimeException | IOException unavailable) {
                subscriptions.remove(entry.getKey());
                inboxSubscriptions.remove(entry.getKey());
                try { session.close(CloseStatus.POLICY_VIOLATION); } catch (IOException ignored) { }
            }
        }
    }
}
