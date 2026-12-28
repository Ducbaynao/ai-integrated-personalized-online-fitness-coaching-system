package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.notification.InAppNotificationService;
import com.fitnesscoaching.platform.modules.notification.LifecycleNotificationWriter;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ChatUpdatesSocketTest {
    @Test void privateMarksReachOnlyLiveInboxSessionsOfTheOwner() throws Exception {
        UUID actor = UUID.randomUUID();
        var social = mock(SocialChatService.class);
        when(social.active(actor)).thenReturn(true);
        var socket = new ChatUpdatesSocket(mock(ChatService.class), mock(InAppNotificationService.class),
                new ObjectMapper(), social);
        var expiry = java.time.Instant.now().plusSeconds(300);
        var phone = presenceSession("phone", actor, expiry);
        var tablet = presenceSession("tablet", actor, expiry);
        var peer = presenceSession("peer", UUID.randomUUID(), expiry);
        var expired = presenceSession("expired", actor, java.time.Instant.EPOCH);
        var idle = presenceSession("idle", actor, expiry);
        socket.afterConnectionEstablished(idle);
        for (var session : List.of(phone, tablet, peer, expired)) {
            socket.afterConnectionEstablished(session);
            socket.handleTextMessage(session, new TextMessage("{\"type\":\"SUBSCRIBE_INBOX\"}"));
            clearInvocations(session);
        }
        var change = new ChatMarksController.MarksChanged(actor);
        socket.marksChanged(change);
        for (var session : List.of(phone, tablet)) {
            assertThat(lastPayload(session)).isEqualTo("{\"type\":\"MARKS_UPDATED\"}");
        }
        for (var session : List.of(peer, expired, idle)) verify(session, never()).sendMessage(any());
        when(social.active(actor)).thenReturn(false);
        socket.marksChanged(change);
        verify(phone, times(1)).sendMessage(any());
    }

    @Test void presenceUsesFreshSocketsAndCurrentFriendshipAndHandlesMultipleDevices() throws Exception {
        ChatService chat = mock(ChatService.class);
        SocialChatService social = mock(SocialChatService.class);
        UUID actor = UUID.randomUUID(), friend = UUID.randomUUID(), stranger = UUID.randomUUID();
        var now = new java.time.Instant[]{java.time.Instant.parse("2026-12-06T00:00:00Z")};
        ChatUpdatesSocket socket = new ChatUpdatesSocket(chat, mock(InAppNotificationService.class), new ObjectMapper(), social) {
            @Override java.time.Instant presenceNow() { return now[0]; }
        };
        when(social.active(any())).thenReturn(true);
        when(social.connections(any())).thenReturn(List.of());
        when(chat.conversations(any(), eq(0), eq(50))).thenReturn(new ChatService.Page<>(List.of(), 0, 50, false));
        var connection = new SocialChatService.Connection(UUID.randomUUID(),
                new com.fitnesscoaching.platform.modules.user.application.port.in.SocialIdentityQuery.Person(friend, "Friend"),
                "ACCEPTED", false, false, 0);
        when(social.connections(actor)).thenReturn(List.of(connection));
        var viewer = presenceSession("viewer", actor, now[0].plusSeconds(3600));
        var device1 = presenceSession("friend-1", friend, now[0].plusSeconds(3600));
        var device2 = presenceSession("friend-2", friend, now[0].plusSeconds(3600));
        var unrelated = presenceSession("stranger", stranger, now[0].plusSeconds(3600));
        for (var peer : List.of(viewer, device1, device2, unrelated)) {
            socket.afterConnectionEstablished(peer);
            socket.handleTextMessage(peer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        }
        socket.afterConnectionClosed(device1, CloseStatus.NORMAL);
        socket.handleTextMessage(viewer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        assertThat(lastPayload(viewer)).contains(friend.toString()).doesNotContain(stranger.toString(), "Friend", "email");
        now[0] = now[0].plusSeconds(46);
        socket.handleTextMessage(viewer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        assertThat(lastPayload(viewer)).doesNotContain(friend.toString());
        socket.handleTextMessage(device2, new TextMessage("{\"type\":\"PRESENCE\"}"));
        when(social.connections(actor)).thenReturn(List.of(new SocialChatService.Connection(connection.id(), connection.person(), "BLOCKED", false, true, 1)));
        socket.handleTextMessage(viewer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        assertThat(lastPayload(viewer)).doesNotContain(friend.toString());
        when(social.connections(actor)).thenReturn(List.of(connection));
        when(social.active(friend)).thenReturn(false);
        socket.handleTextMessage(viewer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        assertThat(lastPayload(viewer)).doesNotContain(friend.toString());
        when(social.active(friend)).thenReturn(true);
        socket.afterConnectionClosed(device2, CloseStatus.NORMAL);
        socket.handleTextMessage(viewer, new TextMessage("{\"type\":\"PRESENCE\"}"));
        assertThat(lastPayload(viewer)).doesNotContain(friend.toString());
    }

    @Test void presenceRejectsExpiredCredentials() throws Exception {
        var social = mock(SocialChatService.class);
        UUID actor = UUID.randomUUID();
        when(social.active(actor)).thenReturn(true);
        var session = presenceSession("expired", actor, java.time.Instant.now().minusSeconds(10));
        var socket = new ChatUpdatesSocket(mock(ChatService.class), mock(InAppNotificationService.class), new ObjectMapper(), social);
        socket.afterConnectionEstablished(session);
        socket.handleTextMessage(session, new TextMessage("{\"type\":\"PRESENCE\"}"));
        verify(session).close(new CloseStatus(1008, "TOKEN_EXPIRED"));
        verify(session, never()).sendMessage(any());
    }

    private static WebSocketSession presenceSession(String id, UUID actor, java.time.Instant expiresAt) {
        var session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn(id);
        when(session.getAttributes()).thenReturn(Map.of("actor", actor, "expiresAt", expiresAt));
        when(session.isOpen()).thenReturn(true);
        return session;
    }

    private static String lastPayload(WebSocketSession session) throws Exception {
        var sent = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
        verify(session, atLeastOnce()).sendMessage(sent.capture());
        return sent.getAllValues().getLast().getPayload();
    }

    @Test void inboxSignalContainsNoMessageBodyAndRechecksAuthority() throws Exception {
        ChatService chat = mock(ChatService.class);
        InAppNotificationService notifications = mock(InAppNotificationService.class);
        ChatUpdatesSocket socket = new ChatUpdatesSocket(chat, notifications, new ObjectMapper(), mock(SocialChatService.class));
        UUID student = UUID.randomUUID(), trainer = UUID.randomUUID();
        UUID period = UUID.randomUUID(), conversation = UUID.randomUUID();
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn("device-1");
        when(session.getAttributes()).thenReturn(Map.<String, Object>of("actor", student));
        when(session.isOpen()).thenReturn(true);
        when(chat.conversations(student, 0, 1)).thenReturn(new ChatService.Page<>(List.of(), 0, 1, false));
        when(chat.detail(student, conversation)).thenReturn(new ChatService.Conversation(conversation, period,
                student, trainer, java.time.Instant.now(), java.time.Instant.now(), true));
        socket.afterConnectionEstablished(session);
        socket.handleTextMessage(session, new TextMessage("{\"type\":\"SUBSCRIBE_INBOX\"}"));
        socket.changed(new ChatService.Changed(student, trainer, period, conversation));
        var sent = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
        verify(session, times(2)).sendMessage(sent.capture());
        assertThat(sent.getAllValues().get(1).getPayload()).contains("CHAT_UPDATED", conversation.toString())
                .doesNotContain("body", "secret");
        verify(chat).detail(student, conversation);

        UUID notificationId = UUID.randomUUID();
        when(notifications.canReadNotice(student, notificationId)).thenReturn(true);
        socket.lifecycleChanged(new LifecycleNotificationWriter.Changed(student, notificationId));
        verify(session, times(3)).sendMessage(sent.capture());
        assertThat(sent.getAllValues().getLast().getPayload()).isEqualTo("{\"type\":\"INBOX_UPDATED\"}");
        verify(notifications).canReadNotice(student, notificationId);

        when(chat.detail(student, conversation)).thenThrow(new ChatFailure("CHAT_CONVERSATION_NOT_FOUND", 404));
        socket.changed(new ChatService.Changed(student, trainer, period, conversation));
        verify(session).close(CloseStatus.POLICY_VIOLATION);
    }

    @Test void updatesAreDeclaredPostCommitOnly() throws Exception {
        var method = ChatUpdatesSocket.class.getMethod("changed", ChatService.Changed.class);
        var listener = method.getAnnotation(TransactionalEventListener.class);
        assertThat(listener).isNotNull();
        assertThat(listener.phase()).isEqualTo(TransactionPhase.AFTER_COMMIT);
        var lifecycle = ChatUpdatesSocket.class.getMethod("lifecycleChanged", LifecycleNotificationWriter.Changed.class)
                .getAnnotation(TransactionalEventListener.class);
        assertThat(lifecycle).isNotNull();
        assertThat(lifecycle.phase()).isEqualTo(TransactionPhase.AFTER_COMMIT);
    }

    @Test void socialInvalidationIsRecipientScopedAndContainsNoPrivatePayload() throws Exception {
        ChatService chat = mock(ChatService.class);
        SocialChatService social = mock(SocialChatService.class);
        UUID actor = UUID.randomUUID();
        ChatUpdatesSocket socket = new ChatUpdatesSocket(chat, mock(InAppNotificationService.class), new ObjectMapper(), social);
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn("social-device"); when(session.isOpen()).thenReturn(true);
        when(session.getAttributes()).thenReturn(Map.<String,Object>of("actor",actor));
        when(chat.conversations(actor,0,1)).thenReturn(new ChatService.Page<>(List.of(),0,1,false));
        when(social.active(actor)).thenReturn(true);
        socket.afterConnectionEstablished(session);
        socket.handleTextMessage(session,new TextMessage("{\"type\":\"SUBSCRIBE_INBOX\"}"));
        socket.socialChanged(new SocialChatService.Changed(java.util.Set.of(UUID.randomUUID())));
        verify(session,times(1)).sendMessage(any());
        socket.socialChanged(new SocialChatService.Changed(java.util.Set.of(actor)));
        var messages = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
        verify(session,times(2)).sendMessage(messages.capture());
        assertThat(messages.getAllValues().getLast().getPayload()).isEqualTo("{\"type\":\"SOCIAL_UPDATED\"}");
        when(social.active(actor)).thenReturn(false);
        socket.socialChanged(new SocialChatService.Changed(java.util.Set.of(actor)));
        verify(session,times(2)).sendMessage(any());
        assertThat(ChatUpdatesSocket.class.getMethod("socialChanged",SocialChatService.Changed.class).getAnnotation(TransactionalEventListener.class).phase()).isEqualTo(TransactionPhase.AFTER_COMMIT);
    }
}
