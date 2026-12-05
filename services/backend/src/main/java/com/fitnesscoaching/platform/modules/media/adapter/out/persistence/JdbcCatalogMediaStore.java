package com.fitnesscoaching.platform.modules.media.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.media.application.port.in.CatalogMediaStore;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.util.UUID;
@Component
public class JdbcCatalogMediaStore implements CatalogMediaStore {
    private final JdbcTemplate jdbc;
    public JdbcCatalogMediaStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public void register(UUID id, UUID owner, String bucket, String key, String filename,
                         String type, long size, String checksum) {
        jdbc.update("""
            INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                original_filename,content_type,size_bytes,checksum_sha256,media_purpose,visibility,scan_status)
            VALUES (?,?,'S3',?,?,?,?,?,?,'EXERCISE_DEMO','PRIVATE','CLEAN')
            """, id, owner, bucket, key, filename, type, size, checksum);
    }
}
