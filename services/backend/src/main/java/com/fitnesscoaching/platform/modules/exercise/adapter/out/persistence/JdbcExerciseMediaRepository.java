package com.fitnesscoaching.platform.modules.exercise.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.exercise.application.port.out.ExerciseMediaRepository;
import com.fitnesscoaching.platform.modules.exercise.domain.AdminExerciseMedia;
import com.fitnesscoaching.platform.common.exception.ExerciseVersionConflictException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.List;
import java.util.UUID;
@Repository
public class JdbcExerciseMediaRepository implements ExerciseMediaRepository {
    private final JdbcTemplate jdbc;
    public JdbcExerciseMediaRepository(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public List<AdminExerciseMedia> list(UUID exerciseId) {
        return jdbc.query("""
            SELECT mf.id,v.id variation_id,v.name,mf.original_filename,mf.content_type,mf.size_bytes,mf.scan_status
            FROM fitness.exercise_variations v JOIN fitness.exercise_media xm ON xm.exercise_variation_id=v.id
            JOIN fitness.media_files mf ON mf.id=xm.media_id
            WHERE v.exercise_id=? AND mf.deleted_at IS NULL AND xm.purpose='DEMO_IMAGE'
            ORDER BY v.name,xm.sort_order,xm.id
            """, (rs,n)->new AdminExerciseMedia(rs.getObject("id",UUID.class),rs.getObject("variation_id",UUID.class),
                rs.getString("name"),rs.getString("original_filename"),rs.getString("content_type"),
                rs.getObject("size_bytes",Long.class),rs.getString("scan_status")),exerciseId);
    }
    private void bump(UUID exerciseId,long version) {
        if(jdbc.update("UPDATE fitness.exercises SET version=version+1,updated_at=now() WHERE id=? AND version=? AND admin_status='DRAFT' AND deleted_at IS NULL",exerciseId,version)!=1)
            throw new ExerciseVersionConflictException("Exercise changed; reload before changing media");
    }
    public void replace(UUID exerciseId,UUID variationId,UUID mediaId,long version) {
        bump(exerciseId,version);
        jdbc.update("DELETE FROM fitness.exercise_media WHERE exercise_variation_id=? AND purpose='DEMO_IMAGE'",variationId);
        jdbc.update("INSERT INTO fitness.exercise_media(exercise_variation_id,media_id,purpose) VALUES (?,?,'DEMO_IMAGE')",variationId,mediaId);
    }
    public void remove(UUID exerciseId,UUID variationId,long version) {
        bump(exerciseId,version);
        // Detach only: retained assets can still be referenced by history or other consumers.
        jdbc.update("DELETE FROM fitness.exercise_media WHERE exercise_variation_id=? AND purpose='DEMO_IMAGE'",variationId);
    }
    public String objectKey(UUID exerciseId,UUID mediaId) {
        return jdbc.query("""
            SELECT mf.object_key FROM fitness.exercise_variations v
            JOIN fitness.exercise_media xm ON xm.exercise_variation_id=v.id
            JOIN fitness.media_files mf ON mf.id=xm.media_id
            WHERE v.exercise_id=? AND mf.id=? AND mf.scan_status='CLEAN' AND mf.deleted_at IS NULL
              AND mf.content_type IN ('image/png','image/jpeg') AND xm.purpose='DEMO_IMAGE'
            """,(rs,n)->rs.getString(1),exerciseId,mediaId).stream().findFirst().orElse(null);
    }
}
