package com.fitnesscoaching.platform.modules.administration.application.service;
import com.fitnesscoaching.platform.common.health.StorageHealthIndicator;
import com.fitnesscoaching.platform.common.health.ScannerHealthIndicator;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import org.springframework.stereotype.Service;
import javax.sql.DataSource;
import java.util.List;
@Service
public class AdminIntegrationHealth {
 private final DataSource database; private final StorageHealthIndicator storage; private final ScannerHealthIndicator scanner;
 public AdminIntegrationHealth(DataSource database, StorageHealthIndicator storage, ScannerHealthIndicator scanner) { this.database=database;this.storage=storage;this.scanner=scanner; }
 public List<OperationalRecord> snapshot() {
  String databaseStatus;
  try (var connection=database.getConnection()) { databaseStatus=connection.isValid(2)?"UP":"DOWN"; } catch(Exception ex) { databaseStatus="DOWN"; }
  return List.of(row("PostgreSQL",databaseStatus),row("Object storage",storage.health().getStatus().getCode()),row("Media scanner",scanner.health().getStatus().getCode()));
 }
 private OperationalRecord row(String name,String status) { return new OperationalRecord(null,name,status,null,null,null,null,null,null); }
}
