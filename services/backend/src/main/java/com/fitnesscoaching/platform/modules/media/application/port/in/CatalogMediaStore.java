package com.fitnesscoaching.platform.modules.media.application.port.in;
import java.util.UUID;
public interface CatalogMediaStore {
    void register(UUID id, UUID owner, String bucket, String key, String filename,
                  String contentType, long size, String checksum);
}
