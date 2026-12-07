package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.config.JwtProperties;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.media.application.port.in.UserAvatarMediaPort;
import com.fitnesscoaching.platform.modules.media.application.service.UserAvatarMediaService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class UserAvatarAndSocialLinksIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres")
    )
            .withDatabaseName("digital_fitness")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtEncoder jwtEncoder;

    @Autowired
    private JwtProperties jwtProperties;

    @MockitoBean
    private UserAvatarMediaPort avatarMediaPort;

    @BeforeEach
    void setUp() throws SQLException {
        try (Connection conn = jdbcTemplate.getDataSource().getConnection()) {
            String actualUrl = conn.getMetaData().getURL();
            int containerPort = postgres.getMappedPort(5432);
            if (!actualUrl.contains(":" + containerPort) || actualUrl.contains(":5433")) {
                throw new IllegalStateException("Refusing to truncate non-container database: " + actualUrl);
            }
        }
        jdbcTemplate.execute("TRUNCATE TABLE fitness.user_social_link_commands, fitness.user_social_links, " +
                "fitness.media_files, fitness.student_profiles, fitness.user_roles, fitness.users CASCADE");
    }

    private String tokenFor(UUID userId, String email) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(now.plus(15, ChronoUnit.MINUTES))
                .id(UUID.randomUUID().toString())
                .claim("email", email)
                .claim("roles", List.of("STUDENT"))
                .build();
        return jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    private UUID insertActiveStudent(String email, String displayName) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?::fitness.account_status, 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, email, passwordEncoder.encode("Secret123!"), displayName, AccountStatus.ACTIVE.name());
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles (user_id, created_at, updated_at)
                VALUES (?, now(), now())
                """, id);
        return id;
    }

    @Test
    @DisplayName("GET/PUT /api/v1/users/me/social-links enforces URL validation, idempotency, and optimistic concurrency")
    void socialLinksLifecycleValidationIdempotencyAndConcurrency() throws Exception {
        UUID userId = insertActiveStudent("social@example.com", "Ngọc Anh");
        String token = tokenFor(userId, "social@example.com");

        mockMvc.perform(get("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version", is(0)))
                .andExpect(jsonPath("$.zaloUrl", nullValue()))
                .andExpect(jsonPath("$.facebookUrl", nullValue()))
                .andExpect(jsonPath("$.instagramUrl", nullValue()));

        String invalidPayload = """
                {
                  "commandKey": "cmd-invalid-1",
                  "expectedVersion": 0,
                  "zaloUrl": "http://zalo.me/123",
                  "facebookUrl": "https://evil.example/fb",
                  "instagramUrl": "https://user:pass@instagram.com/na"
                }
                """;
        mockMvc.perform(put("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invalidPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode", is("VALIDATION_FAILED")));

        String validPayload = """
                {
                  "commandKey": "cmd-save-1",
                  "expectedVersion": 0,
                  "zaloUrl": "https://zalo.me/0901234567",
                  "facebookUrl": "https://www.facebook.com/ngocanh",
                  "instagramUrl": "https://www.instagram.com/ngocanh.fit"
                }
                """;
        mockMvc.perform(put("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version", is(1)))
                .andExpect(jsonPath("$.zaloUrl", is("https://zalo.me/0901234567")))
                .andExpect(jsonPath("$.facebookUrl", is("https://www.facebook.com/ngocanh")))
                .andExpect(jsonPath("$.instagramUrl", is("https://www.instagram.com/ngocanh.fit")));

        // Idempotent replay with identical commandKey + payload returns version 1 without bumping
        mockMvc.perform(put("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version", is(1)));

        // Reusing commandKey with different payload returns 409 SOCIAL_LINK_COMMAND_CONFLICT
        String conflictingCmdPayload = """
                {
                  "commandKey": "cmd-save-1",
                  "expectedVersion": 1,
                  "zaloUrl": "https://zalo.me/999",
                  "facebookUrl": null,
                  "instagramUrl": null
                }
                """;
        mockMvc.perform(put("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(conflictingCmdPayload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("SOCIAL_LINK_COMMAND_CONFLICT")));

        // Stale expectedVersion returns 409 SOCIAL_LINK_VERSION_CONFLICT
        String staleVersionPayload = """
                {
                  "commandKey": "cmd-save-2",
                  "expectedVersion": 0,
                  "zaloUrl": null,
                  "facebookUrl": null,
                  "instagramUrl": null
                }
                """;
        mockMvc.perform(put("/api/v1/users/me/social-links")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(staleVersionPayload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("SOCIAL_LINK_VERSION_CONFLICT")));
    }

    @Test
    @DisplayName("POST/GET/DELETE /api/v1/users/me/avatar manages avatar_media_id and /users/me projection")
    void avatarUploadReadReplaceAndDelete() throws Exception {
        UUID userId = insertActiveStudent("avatar@example.com", "Ngọc Anh");
        String token = tokenFor(userId, "avatar@example.com");

        mockMvc.perform(get("/api/v1/users/me/avatar")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode", is("AVATAR_NOT_FOUND")));

        UUID media1 = UUID.randomUUID();
        byte[] bytes1 = "png-bytes-1".getBytes(StandardCharsets.UTF_8);
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files (id, owner_user_id, storage_provider, bucket_name, object_key, original_filename, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'S3', 'bucket', 'avatars/1.png', '1.png', 'image/png', ?, 'USER_AVATAR', 'PRIVATE', 'CLEAN')
                """, media1, userId, bytes1.length);
        when(avatarMediaPort.uploadAvatar(eq(userId), any(), eq("avatar.png")))
                .thenReturn(new UserAvatarMediaPort.UploadedAvatar(media1, "image/png", bytes1.length));
        when(avatarMediaPort.loadAvatar(media1, userId))
                .thenReturn(new UserAvatarMediaPort.LoadedAvatar(bytes1, "image/png"));

        mockMvc.perform(multipart("/api/v1/users/me/avatar")
                        .file(new MockMultipartFile("file", "avatar.png", "image/png", bytes1))
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mediaId", is(media1.toString())))
                .andExpect(jsonPath("$.contentType", is("image/png")));

        mockMvc.perform(get("/api/v1/users/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatarMediaId", is(media1.toString())));

        mockMvc.perform(get("/api/v1/users/me/avatar")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(content().contentType("image/png"))
                .andExpect(content().bytes(bytes1));

        // Replacing avatar soft-deletes previous mediaId
        UUID media2 = UUID.randomUUID();
        byte[] bytes2 = "jpg-bytes-2".getBytes(StandardCharsets.UTF_8);
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files (id, owner_user_id, storage_provider, bucket_name, object_key, original_filename, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'S3', 'bucket', 'avatars/2.jpg', '2.jpg', 'image/jpeg', ?, 'USER_AVATAR', 'PRIVATE', 'CLEAN')
                """, media2, userId, bytes2.length);
        when(avatarMediaPort.uploadAvatar(eq(userId), any(), eq("avatar2.jpg")))
                .thenReturn(new UserAvatarMediaPort.UploadedAvatar(media2, "image/jpeg", bytes2.length));

        mockMvc.perform(multipart("/api/v1/users/me/avatar")
                        .file(new MockMultipartFile("file", "avatar2.jpg", "image/jpeg", bytes2))
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mediaId", is(media2.toString())));

        verify(avatarMediaPort).softDeleteAvatar(media1, userId);

        mockMvc.perform(delete("/api/v1/users/me/avatar")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        verify(avatarMediaPort).softDeleteAvatar(media2, userId);
        UUID dbAvatar = jdbcTemplate.queryForObject("SELECT avatar_media_id FROM fitness.users WHERE id = ?", UUID.class, userId);
        assertThat(dbAvatar).isNull();
    }
}
