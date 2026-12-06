package com.fitnesscoaching.platform.modules.user.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.UserNotFoundException;
import com.fitnesscoaching.platform.modules.media.application.port.in.UserAvatarMediaPort;
import com.fitnesscoaching.platform.modules.media.application.service.UserAvatarMediaService;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class UserAvatarService {

    private final JdbcTemplate jdbc;
    private final AccountErasureFence accounts;
    private final UserAvatarMediaPort avatarMedia;
    private final Clock clock;

    public UserAvatarService(
            JdbcTemplate jdbc,
            AccountErasureFence accounts,
            UserAvatarMediaPort avatarMedia,
            Clock clock
    ) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.avatarMedia = avatarMedia;
        this.clock = clock;
    }

    @Transactional
    public AvatarResult uploadAvatar(UUID userId, byte[] fileBytes, String filename) {
        requireActiveAccountLocked(userId);
        UUID previousMediaId = findAvatarMediaId(userId);
        UserAvatarMediaPort.UploadedAvatar uploaded = avatarMedia.uploadAvatar(userId, fileBytes, filename);
        Instant now = Instant.now(clock);
        int updated = jdbc.update(
                "UPDATE fitness.users SET avatar_media_id = ?, updated_at = ? WHERE id = ?",
                uploaded.mediaId(), Timestamp.from(now), userId
        );
        if (updated == 0) {
            throw new UserNotFoundException("User not found: " + userId);
        }
        if (previousMediaId != null && !previousMediaId.equals(uploaded.mediaId())) {
            avatarMedia.softDeleteAvatar(previousMediaId, userId);
        }
        return new AvatarResult(uploaded.mediaId(), uploaded.contentType(), uploaded.sizeBytes(), now);
    }

    @Transactional(readOnly = true)
    public UserAvatarMediaPort.LoadedAvatar loadAvatar(UUID userId) {
        if (!accounts.isActiveWithoutErasure(userId)) {
            throw new AccountUnavailableException("Authenticated account is unavailable.");
        }
        UUID mediaId = findAvatarMediaId(userId);
        if (mediaId == null) {
            throw new UserAvatarMediaService.AvatarNotFoundException("Avatar is not set.");
        }
        return avatarMedia.loadAvatar(mediaId, userId);
    }

    @Transactional
    public void deleteAvatar(UUID userId) {
        requireActiveAccountLocked(userId);
        UUID previousMediaId = findAvatarMediaId(userId);
        if (previousMediaId == null) {
            return;
        }
        Instant now = Instant.now(clock);
        jdbc.update(
                "UPDATE fitness.users SET avatar_media_id = NULL, updated_at = ? WHERE id = ?",
                Timestamp.from(now), userId
        );
        avatarMedia.softDeleteAvatar(previousMediaId, userId);
    }

    private void requireActiveAccountLocked(UUID userId) {
        if (!accounts.lockActiveWithoutErasure(userId)) {
            throw new AccountUnavailableException("Authenticated account is unavailable.");
        }
    }

    private UUID findAvatarMediaId(UUID userId) {
        List<UUID> rows = jdbc.query(
                "SELECT avatar_media_id FROM fitness.users WHERE id = ?",
                (rs, rowNum) -> rs.getObject("avatar_media_id", UUID.class),
                userId
        );
        if (rows.isEmpty()) {
            throw new UserNotFoundException("User not found: " + userId);
        }
        return rows.getFirst();
    }

    public record AvatarResult(UUID mediaId, String contentType, long sizeBytes, Instant updatedAt) {}
}
