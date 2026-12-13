package com.fitnesscoaching.platform.modules.exercise.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.exercise.application.port.out.ExerciseImageQuery;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.Optional;
import java.util.UUID;

@Repository
public class JdbcExerciseImageQuery implements ExerciseImageQuery {
    private final NamedParameterJdbcTemplate jdbc;
    public JdbcExerciseImageQuery(NamedParameterJdbcTemplate jdbc) { this.jdbc = jdbc; }

    public Optional<ImageLocation> find(UUID exerciseId, UUID mediaId) {
        var params = new MapSqlParameterSource("exerciseId", exerciseId);
        String selected = "";
        if (mediaId != null) {
            params.addValue("mediaId", mediaId);
            selected = " AND mf.id = :mediaId ";
        }
        return jdbc.query("""
            SELECT mf.bucket_name, mf.object_key, mf.content_type
            FROM fitness.exercises e
            JOIN fitness.exercise_variations v ON v.exercise_id = e.id
            JOIN fitness.exercise_media xm ON xm.exercise_variation_id = v.id
            JOIN fitness.media_files mf ON mf.id = xm.media_id
            WHERE e.id = :exerciseId AND e.admin_status = 'ACTIVE' AND e.deleted_at IS NULL
              AND v.is_active = true AND mf.deleted_at IS NULL AND mf.scan_status = 'CLEAN'
              AND mf.storage_provider = 'S3' AND mf.media_purpose = 'EXERCISE_DEMO'
              AND mf.content_type IN ('image/png', 'image/jpeg')
              AND xm.purpose IN ('THUMBNAIL', 'DEMO_IMAGE')
            """ + selected + """
            ORDER BY v.is_default DESC, CASE WHEN xm.purpose = 'THUMBNAIL' THEN 0 ELSE 1 END,
                     v.id, xm.sort_order, xm.id
            LIMIT 1
            """, params, (rs, n) -> new ImageLocation(rs.getString(1), rs.getString(2), rs.getString(3)))
                .stream().findFirst();
    }
}
