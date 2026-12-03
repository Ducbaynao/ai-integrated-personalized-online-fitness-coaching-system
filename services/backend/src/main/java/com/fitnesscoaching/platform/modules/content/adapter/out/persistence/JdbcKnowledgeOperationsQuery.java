package com.fitnesscoaching.platform.modules.content.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeOperationsQuery;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
@Repository
public class JdbcKnowledgeOperationsQuery implements KnowledgeOperationsQuery {
 private final JdbcTemplate jdbc;
 public JdbcKnowledgeOperationsQuery(JdbcTemplate jdbc) { this.jdbc = jdbc; }
 private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }
 public List<OperationalRecord> listOperations(String status, int limit, long offset) {
  return jdbc.query("SELECT id, run_type AS kind, status, attempt_count, max_attempts, next_attempt_at, created_at, knowledge_version_id AS related_id FROM fitness.knowledge_processing_runs WHERE (? = '' OR status::text = ?) ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
   (rs, n) -> new OperationalRecord((UUID) rs.getObject("id"), rs.getString("kind"), rs.getString("status"),
    rs.getObject("attempt_count", Integer.class), rs.getObject("max_attempts", Integer.class), instant(rs.getTimestamp("next_attempt_at")),
    instant(rs.getTimestamp("created_at")), (UUID) rs.getObject("related_id"), null), status, status, limit, offset);
 }
 public long countOperations(String status) {
  Long count = jdbc.queryForObject("SELECT count(*) FROM fitness.knowledge_processing_runs WHERE (? = '' OR status::text = ?)", Long.class, status, status);
  return count == null ? 0 : count;
 }
}
