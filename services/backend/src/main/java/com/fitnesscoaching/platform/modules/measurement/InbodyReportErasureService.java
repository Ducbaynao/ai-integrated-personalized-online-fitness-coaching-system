package com.fitnesscoaching.platform.modules.measurement;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
@Service public class InbodyReportErasureService implements InbodyReportErasure {
 private final JdbcTemplate db;
 public InbodyReportErasureService(JdbcTemplate db) { this.db=db; }
 @Override @Transactional(propagation=Propagation.MANDATORY)
 public void minimizeReports(UUID owner) {
  db.update("DELETE FROM fitness.inbody_report_commands WHERE owner_id=?",owner);
  db.update("UPDATE fitness.inbody_reports SET fields='{}'::jsonb,history='[]'::jsonb,provenance_json=NULL WHERE owner_id=?",owner);
 }
}
