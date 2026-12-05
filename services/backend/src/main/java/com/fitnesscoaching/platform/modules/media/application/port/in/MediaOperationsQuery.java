package com.fitnesscoaching.platform.modules.media.application.port.in;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import java.util.List;
public interface MediaOperationsQuery { List<OperationalRecord> scanSummary(String status); }
