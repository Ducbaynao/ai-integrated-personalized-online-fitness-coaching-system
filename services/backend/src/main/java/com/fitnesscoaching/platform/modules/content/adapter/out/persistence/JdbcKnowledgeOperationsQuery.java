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
  return jdbc.query("""
   SELECT r.id,r.run_type AS kind,r.status,r.attempt_count,r.max_attempts,r.next_attempt_at,r.created_at,
          r.knowledge_version_id AS related_id, d.title, d.id AS document_id,
          GREATEST(r.created_at,r.started_at,r.completed_at,r.locked_at) AS updated_at,
          (r.error_message IS NOT NULL AND r.error_message <> '') AS error_present
   FROM fitness.knowledge_processing_runs r
   JOIN fitness.knowledge_versions v ON v.id=r.knowledge_version_id
   LEFT JOIN fitness.knowledge_documents d ON d.id=v.knowledge_document_id AND d.deleted_at IS NULL
   WHERE (? = '' OR r.status::text = ?) ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?
   """, (rs,n)->new OperationalRecord(rs.getObject("id",UUID.class),rs.getString("kind"),rs.getString("status"),
    rs.getObject("attempt_count",Integer.class),rs.getObject("max_attempts",Integer.class),instant(rs.getTimestamp("next_attempt_at")),
    instant(rs.getTimestamp("created_at")),rs.getObject("related_id",UUID.class),null,
    rs.getString("title"),rs.getObject("document_id",UUID.class),instant(rs.getTimestamp("updated_at")),rs.getBoolean("error_present")),status,status,limit,offset);
 }
 public long countOperations(String status) {
  Long count = jdbc.queryForObject("SELECT count(*) FROM fitness.knowledge_processing_runs WHERE (? = '' OR status::text = ?)", Long.class, status, status);
  return count == null ? 0 : count;
 }
}
