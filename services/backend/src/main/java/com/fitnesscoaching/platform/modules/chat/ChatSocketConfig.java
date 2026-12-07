package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.util.Map;
import java.util.UUID;

@Configuration
@EnableWebSocket
public class ChatSocketConfig implements WebSocketConfigurer {
    private final ChatUpdatesSocket socket;
    private final JwtDecoder decoder;
    private final UserAccountStatusQuery accounts;
    private final String[] origins;
    public ChatSocketConfig(ChatUpdatesSocket socket, JwtDecoder decoder, UserAccountStatusQuery accounts,
                            @Value("${app.cors.allowed-origins:}") String[] origins) {
        this.socket = socket; this.decoder = decoder; this.accounts = accounts;
        this.origins = java.util.Arrays.stream(origins).map(String::trim).filter(value -> !value.isEmpty()).toArray(String[]::new);
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(socket, "/api/v1/chat/updates").setAllowedOrigins(origins).addInterceptors(new HandshakeInterceptor() {
            @Override
            public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                    WebSocketHandler handler, Map<String, Object> attributes) {
                String header = request.getHeaders().getFirst("Authorization");
                if (header == null && request.getPrincipal() instanceof JwtAuthenticationToken authentication)
                    header = "Bearer " + authentication.getToken().getTokenValue();
                if (header == null || !header.startsWith("Bearer ")) {
                    response.setStatusCode(HttpStatus.UNAUTHORIZED); return false;
                }
                try {
                    var jwt = decoder.decode(header.substring(7));
                    UUID actor = UUID.fromString(jwt.getSubject());
                    if (accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE) {
                        response.setStatusCode(HttpStatus.FORBIDDEN); return false;
                    }
                    attributes.put("actor", actor);
                    if (jwt.getExpiresAt() != null) attributes.put("expiresAt", jwt.getExpiresAt());
                    return true;
                } catch (RuntimeException invalid) {
                    response.setStatusCode(HttpStatus.UNAUTHORIZED); return false;
                }
            }
            @Override public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                    WebSocketHandler handler, Exception exception) {}
        });
    }
}
