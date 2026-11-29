package com.fitnesscoaching.platform.common.security;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.assertj.core.api.Assertions.assertThat;
class ChatSocketBearerTokenResolverTest {
    private final ChatSocketBearerTokenResolver resolver = new ChatSocketBearerTokenResolver();
    private MockHttpServletRequest upgrade(String path, String protocols) {
        var request = new MockHttpServletRequest("GET", path);
        request.addHeader("Upgrade", "websocket"); request.addHeader("Sec-WebSocket-Protocol", protocols); return request;
    }
    @Test void acceptsCredentialOnlyOnExactVersionedUpgradeAndRetainsNativeAuthorization() {
        assertThat(resolver.resolve(upgrade("/api/v1/chat/updates", "fitness-chat.v1, auth.bearer.header.payload.signature"))).isEqualTo("header.payload.signature");
        var nativeRequest = upgrade("/api/v1/chat/updates", "fitness-chat.v1"); nativeRequest.addHeader("Authorization", "Bearer native-token");
        assertThat(resolver.resolve(nativeRequest)).isEqualTo("native-token");
    }
    @Test void rejectsRestOtherPathsUnversionedAmbiguousAndInvalidProtocols() {
        assertThat(resolver.resolve(upgrade("/api/v1/chat/conversations", "fitness-chat.v1, auth.bearer.token"))).isNull();
        var rest = upgrade("/api/v1/chat/updates", "fitness-chat.v1, auth.bearer.token"); rest.removeHeader("Upgrade");
        assertThat(resolver.resolve(rest)).isNull();
        assertThat(resolver.resolve(upgrade("/api/v1/chat/updates", "auth.bearer.token"))).isNull();
        assertThat(resolver.resolve(upgrade("/api/v1/chat/updates", "fitness-chat.v1, auth.bearer.one, auth.bearer.two"))).isNull();
        assertThat(resolver.resolve(upgrade("/api/v1/chat/updates", "fitness-chat.v1, auth.bearer.bad/token"))).isNull();
    }
}
