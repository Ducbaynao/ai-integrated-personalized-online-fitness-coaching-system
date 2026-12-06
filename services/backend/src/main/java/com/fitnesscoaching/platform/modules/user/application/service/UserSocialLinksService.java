package com.fitnesscoaching.platform.modules.user.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.FieldErrorDto;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

@Service
public class UserSocialLinksService {

    private static final int MAX_URL_LENGTH = 512;
    private static final Map<String, String> ALLOWED_DOMAINS = Map.of(
            "zaloUrl", "zalo.me",
            "facebookUrl", "facebook.com",
            "instagramUrl", "instagram.com"
    );

    private final JdbcTemplate jdbc;
    private final AccountErasureFence accounts;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public UserSocialLinksService(
            JdbcTemplate jdbc,
            AccountErasureFence accounts,
            ObjectMapper objectMapper,
            Clock clock
    ) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public SocialLinksView getSocialLinks(UUID userId) {
        if (!accounts.isActiveWithoutErasure(userId)) {
            throw new AccountUnavailableException("Authenticated account is unavailable.");
        }
        return loadSocialLinks(userId);
    }

    @Transactional
    public SocialLinksView updateSocialLinks(UUID userId, UpdateSocialLinksCommand command) {
        if (!accounts.lockActiveWithoutErasure(userId)) {
            throw new AccountUnavailableException("Authenticated account is unavailable.");
        }
        if (command == null || command.commandKey() == null || command.commandKey().isBlank()
                || command.commandKey().length() > 120) {
            throw new ApplicationValidationException(
                    "commandKey must be between 1 and 120 characters",
                    List.of(new FieldErrorDto("commandKey", "NotBlank", "commandKey is required"))
            );
        }
        if (command.expectedVersion() != null && command.expectedVersion() < 0) {
            throw new ApplicationValidationException(
                    "expectedVersion must be non-negative",
                    List.of(new FieldErrorDto("expectedVersion", "Min", "expectedVersion must be >= 0"))
            );
        }

        List<FieldErrorDto> errors = new ArrayList<>();
        String zalo = normalizeAndValidate("zaloUrl", command.zaloUrl(), errors);
        String facebook = normalizeAndValidate("facebookUrl", command.facebookUrl(), errors);
        String instagram = normalizeAndValidate("instagramUrl", command.instagramUrl(), errors);
        if (!errors.isEmpty()) {
            throw new ApplicationValidationException("Invalid social link URL", errors);
        }

        String requestJson = canonicalRequestJson(command.expectedVersion(), zalo, facebook, instagram);
        List<Map<String, Object>> existingCmd = jdbc.queryForList("""
                SELECT request_json::text AS request_json, response_json::text AS response_json
                FROM fitness.user_social_link_commands
                WHERE user_id = ? AND command_key = ?
                """, userId, command.commandKey().trim());

        if (!existingCmd.isEmpty()) {
            String prevReq = String.valueOf(existingCmd.getFirst().get("request_json"));
            String prevRes = String.valueOf(existingCmd.getFirst().get("response_json"));
            if (!jsonTreesEqual(prevReq, requestJson)) {
                throw new SocialLinkConflictException(
                        "SOCIAL_LINK_COMMAND_CONFLICT",
                        "commandKey was already used with different social links payload"
                );
            }
            return readViewJson(prevRes);
        }

        long currentVersion = lockCurrentVersion(userId);
        if (command.expectedVersion() != null && command.expectedVersion() != currentVersion) {
            throw new SocialLinkConflictException(
                    "SOCIAL_LINK_VERSION_CONFLICT",
                    "Social links were updated concurrently"
            );
        }

        long nextVersion = currentVersion + 1;
        Instant now = Instant.now(clock);
        Timestamp nowTs = Timestamp.from(now);
        jdbc.update("""
                INSERT INTO fitness.user_social_links (user_id, version, zalo_url, facebook_url, instagram_url, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (user_id) DO UPDATE SET
                    version = EXCLUDED.version,
                    zalo_url = EXCLUDED.zalo_url,
                    facebook_url = EXCLUDED.facebook_url,
                    instagram_url = EXCLUDED.instagram_url,
                    updated_at = EXCLUDED.updated_at
                """, userId, nextVersion, zalo, facebook, instagram, nowTs);

        SocialLinksView result = new SocialLinksView(nextVersion, zalo, facebook, instagram, now);
        jdbc.update("""
                INSERT INTO fitness.user_social_link_commands (user_id, command_key, request_json, response_json, created_at)
                VALUES (?, ?, ?::jsonb, ?::jsonb, ?)
                """, userId, command.commandKey().trim(), requestJson, serializeView(result), nowTs);

        return result;
    }

    private long lockCurrentVersion(UUID userId) {
        List<Long> rows = jdbc.query(
                "SELECT version FROM fitness.user_social_links WHERE user_id = ? FOR UPDATE",
                (rs, rowNum) -> rs.getLong("version"),
                userId
        );
        return rows.isEmpty() ? 0L : rows.getFirst();
    }

    private SocialLinksView loadSocialLinks(UUID userId) {
        List<SocialLinksView> rows = jdbc.query("""
                SELECT version, zalo_url, facebook_url, instagram_url, updated_at
                FROM fitness.user_social_links
                WHERE user_id = ?
                """, (rs, rowNum) -> new SocialLinksView(
                rs.getLong("version"),
                rs.getString("zalo_url"),
                rs.getString("facebook_url"),
                rs.getString("instagram_url"),
                rs.getTimestamp("updated_at") != null ? rs.getTimestamp("updated_at").toInstant() : null
        ), userId);
        return rows.isEmpty() ? new SocialLinksView(0L, null, null, null, null) : rows.getFirst();
    }

    private static String normalizeAndValidate(String field, String raw, List<FieldErrorDto> errors) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > MAX_URL_LENGTH) {
            errors.add(new FieldErrorDto(field, "Size", field + " exceeds max length of " + MAX_URL_LENGTH));
            return null;
        }
        String expectedDomain = ALLOWED_DOMAINS.get(field);
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (!"https".equals(scheme)
                    || uri.getRawUserInfo() != null
                    || host.isEmpty()
                    || !(host.equals(expectedDomain) || host.endsWith("." + expectedDomain))) {
                errors.add(new FieldErrorDto(field, "InvalidUrl",
                        "URL must use https://" + expectedDomain + "/..."));
                return null;
            }
            return trimmed;
        } catch (IllegalArgumentException ex) {
            errors.add(new FieldErrorDto(field, "InvalidUrl",
                    "URL must use https://" + expectedDomain + "/..."));
            return null;
        }
    }

    private String canonicalRequestJson(Long expectedVersion, String zalo, String facebook, String instagram) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("expectedVersion", expectedVersion);
        payload.put("zaloUrl", zalo);
        payload.put("facebookUrl", facebook);
        payload.put("instagramUrl", instagram);
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to serialize social links command", e);
        }
    }

    private String serializeView(SocialLinksView view) {
        try {
            return objectMapper.writeValueAsString(view);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to serialize social links response", e);
        }
    }

    private SocialLinksView readViewJson(String json) {
        try {
            return objectMapper.readValue(json, SocialLinksView.class);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to read stored social links response", e);
        }
    }

    private boolean jsonTreesEqual(String a, String b) {
        try {
            return Objects.equals(objectMapper.readTree(a), objectMapper.readTree(b));
        } catch (Exception e) {
            return false;
        }
    }

    public record UpdateSocialLinksCommand(
            String commandKey,
            Long expectedVersion,
            String zaloUrl,
            String facebookUrl,
            String instagramUrl
    ) {}

    public record SocialLinksView(
            long version,
            String zaloUrl,
            String facebookUrl,
            String instagramUrl,
            Instant updatedAt
    ) {}

    public static final class SocialLinkConflictException extends RuntimeException {
        public final String errorCode;

        public SocialLinkConflictException(String errorCode, String message) {
            super(message);
            this.errorCode = errorCode;
        }
    }
}
