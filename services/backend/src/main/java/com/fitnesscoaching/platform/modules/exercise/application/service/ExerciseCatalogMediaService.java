package com.fitnesscoaching.platform.modules.exercise.application.service;

import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.UUID;

@Service
@Transactional(readOnly=true)
public class ExerciseCatalogMediaService {
    private final JdbcTemplate jdbc;
    private final BinaryMediaStorage storage;
    private final UserAccountStatusQuery accounts;
    public ExerciseCatalogMediaService(JdbcTemplate jdbc,@Qualifier("binaryMediaStorage") BinaryMediaStorage storage,UserAccountStatusQuery accounts) {
        this.jdbc=jdbc;this.storage=storage;this.accounts=accounts;
    }
    public record Content(byte[] bytes,String contentType) {}
    public Content read(UUID actor,UUID exercise,UUID media) {
        if(accounts.getAccountStatus(actor).orElse(null)!=AccountStatus.ACTIVE) throw missing();
        var rows=jdbc.queryForList("""
            SELECT mf.object_key,mf.content_type,mf.checksum_sha256 FROM fitness.exercises e
            JOIN fitness.exercise_variations v ON v.exercise_id=e.id AND v.is_active=true
            JOIN fitness.exercise_media em ON em.exercise_variation_id=v.id
            JOIN fitness.media_files mf ON mf.id=em.media_id
            WHERE e.id=? AND e.admin_status='ACTIVE' AND e.deleted_at IS NULL
              AND em.purpose IN ('THUMBNAIL','DEMO_IMAGE','TECHNIQUE_GUIDE')
              AND mf.media_purpose='EXERCISE_DEMO' AND mf.scan_status='CLEAN' AND mf.deleted_at IS NULL
              AND mf.content_type IN ('image/jpeg','image/png') AND mf.bucket_name=?
              AND (?::uuid IS NULL OR mf.id=?::uuid)
            ORDER BY v.is_default DESC,v.id,em.sort_order,em.id LIMIT 1
            """,exercise,storage.bucket(),media,media);
        if(rows.isEmpty()) throw missing();
        var row=rows.getFirst();byte[] bytes=storage.loadFile(row.get("object_key").toString());
        if(row.get("checksum_sha256")!=null && !CuratedCatalogDataset.sha(bytes).equals(row.get("checksum_sha256")))
            throw new com.fitnesscoaching.platform.common.exception.StorageUnavailableException("Catalog image checksum differs from registered content");
        return new Content(bytes,row.get("content_type").toString());
    }
    private static ExerciseNotFoundException missing() { return new ExerciseNotFoundException("Exercise image is not available"); }
}
