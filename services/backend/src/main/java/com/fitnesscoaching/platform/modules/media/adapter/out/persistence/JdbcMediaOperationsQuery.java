package com.fitnesscoaching.platform.modules.media.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.media.application.port.in.MediaOperationsQuery;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.List;
@Repository
public class JdbcMediaOperationsQuery implements MediaOperationsQuery {
 private final JdbcTemplate jdbc;
 public JdbcMediaOperationsQuery(JdbcTemplate jdbc) { this.jdbc = jdbc; }
 public List<OperationalRecord> scanSummary(String status) {
  return jdbc.query("SELECT scan_status, count(*) AS count FROM fitness.media_files WHERE deleted_at IS NULL AND (? = '' OR scan_status = ?) GROUP BY scan_status ORDER BY scan_status",
   (rs, n) -> new OperationalRecord(null, "MEDIA_SCAN", rs.getString("scan_status"), null, null, null, null, null, rs.getLong("count")), status, status);
 }
}
