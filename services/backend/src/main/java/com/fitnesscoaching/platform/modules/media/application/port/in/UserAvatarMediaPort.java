package com.fitnesscoaching.platform.modules.media.application.port.in;

import java.util.UUID;

public interface UserAvatarMediaPort {
    int MAX_AVATAR_BYTES = 2 * 1024 * 1024;

    UploadedAvatar uploadAvatar(UUID actorId, byte[] fileBytes, String filename);

    LoadedAvatar loadAvatar(UUID mediaId, UUID ownerUserId);

    void softDeleteAvatar(UUID mediaId, UUID ownerUserId);

    record UploadedAvatar(UUID mediaId, String contentType, long sizeBytes) {}

    record LoadedAvatar(byte[] bytes, String contentType) {}
}
