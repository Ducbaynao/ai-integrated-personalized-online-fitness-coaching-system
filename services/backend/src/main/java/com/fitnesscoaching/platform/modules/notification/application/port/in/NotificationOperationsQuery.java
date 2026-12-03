package com.fitnesscoaching.platform.modules.notification.application.port.in;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import java.util.List;
public interface NotificationOperationsQuery {
 List<OperationalRecord> listOperations(String status, int limit, long offset);
 long countOperations(String status);
}
