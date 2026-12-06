package com.fitnesscoaching.platform.modules.media.application.port.out;

import java.util.Set;
import java.util.UUID;

/**
 * Module-owned extension point for declaring non-Chat foreign keys to {@code fitness.media_files}
 * and verifying whether a specific media object is referenced outside Chat.
 */
public interface NonChatMediaReferencePort {

    record MediaForeignKey(String schema, String table, String column) {}

    Set<MediaForeignKey> coveredForeignKeys();

    boolean isReferenced(UUID mediaId);
}
