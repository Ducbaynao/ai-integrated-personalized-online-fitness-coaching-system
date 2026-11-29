package com.fitnesscoaching.platform.common.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;

/** Browser WebSocket cannot set Authorization. JWT validation still runs in the resource-server chain. */
public final class ChatSocketBearerTokenResolver implements BearerTokenResolver {
    private final DefaultBearerTokenResolver headers = new DefaultBearerTokenResolver();
    @Override public String resolve(HttpServletRequest request) {
        String bearer = headers.resolve(request);
        if (bearer != null) return bearer;
        if (!"GET".equals(request.getMethod()) || !"/api/v1/chat/updates".equals(request.getRequestURI())
                || !"websocket".equalsIgnoreCase(request.getHeader("Upgrade"))) return null;
        String protocols = request.getHeader("Sec-WebSocket-Protocol");
        if (protocols == null) return null;
        String token = null; boolean version = false;
        for (String item : protocols.split(",")) {
            String protocol = item.trim();
            if ("fitness-chat.v1".equals(protocol)) version = true;
            if (protocol.startsWith("auth.bearer.")) {
                if (token != null) return null;
                token = protocol.substring("auth.bearer.".length());
                if (token.isEmpty() || !token.matches("[A-Za-z0-9_.-]+")) return null;
            }
        }
        return version ? token : null;
    }
}
