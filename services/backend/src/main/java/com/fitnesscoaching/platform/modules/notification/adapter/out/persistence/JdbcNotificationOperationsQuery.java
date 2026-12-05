package com.fitnesscoaching.platform.modules.notification.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.notification.application.port.in.NotificationOperationsQuery;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
@Repository
public class JdbcNotificationOperationsQuery implements NotificationOperationsQuery {
 private final JdbcTemplate jdbc;
 public JdbcNotificationOperationsQuery(JdbcTemplate jdbc) { this.jdbc = jdbc; }
 private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }
 public List<OperationalRecord> listOperations(String status, int limit, long offset) {
  return jdbc.query("SELECT id, channel::text AS kind, status::text, attempt_count, NULL::integer AS max_attempts, NULL::timestamptz AS next_attempt_at, last_attempt_at AS created_at, notification_id AS related_id FROM fitness.notification_deliveries WHERE (? = '' OR status::text = ?) ORDER BY last_attempt_at DESC NULLS LAST, id DESC LIMIT ? OFFSET ?",
   (rs, n) -> new OperationalRecord((UUID) rs.getObject("id"), rs.getString("kind"), rs.getString("status"),
    rs.getObject("attempt_count", Integer.class), rs.getObject("max_attempts", Integer.class), instant(rs.getTimestamp("next_attempt_at")),
    instant(rs.getTimestamp("created_at")), (UUID) rs.getObject("related_id"), null), status, status, limit, offset);
 }
 public long countOperations(String status) {
  Long count = jdbc.queryForObject("SELECT count(*) FROM fitness.notification_deliveries WHERE (? = '' OR status::text = ?)", Long.class, status, status);
  return count == null ? 0 : count;
 }
}
