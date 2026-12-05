package com.fitnesscoaching.platform.modules.administration.application.service;
import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.operations.OperationalPage;
import com.fitnesscoaching.platform.common.operations.OperationalRecord;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeOperationsQuery;
import com.fitnesscoaching.platform.modules.notification.application.port.in.NotificationOperationsQuery;
import com.fitnesscoaching.platform.modules.media.application.port.in.MediaOperationsQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserPermissionQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
@Service
@Transactional(readOnly = true)
public class AdminOperationsService {
 private final KnowledgeOperationsQuery knowledge;
 private final NotificationOperationsQuery notifications;
 private final MediaOperationsQuery media;
 private final UserAccountStatusQuery accounts;
 private final UserRoleQuery roles;
 private final UserPermissionQuery permissions;
 private final Clock clock;
 private final AdminIntegrationHealth health;
 public AdminOperationsService(KnowledgeOperationsQuery knowledge, NotificationOperationsQuery notifications,
   MediaOperationsQuery media, UserAccountStatusQuery accounts, UserRoleQuery roles, UserPermissionQuery permissions, Clock clock, AdminIntegrationHealth health) {
  this.knowledge = knowledge; this.notifications = notifications; this.media = media;
  this.accounts = accounts; this.roles = roles; this.permissions = permissions; this.clock = clock; this.health = health;
 }
 public OperationalPage list(UUID actor, String kind, String status, int page, int size) {
  if (actor == null || accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE
    || !roles.hasActiveRole(actor, "ADMIN") || !permissions.hasActivePermission(actor, "SYSTEM_CONFIG_MANAGE"))
   throw new AccessDeniedException("Active administrator with SYSTEM_CONFIG_MANAGE required");
  if (page < 0 || size < 1 || size > 100) throw new ApplicationValidationException("Page must be nonnegative; size between 1 and 100");
  Set<String> states = switch (kind) {
   case "jobs" -> Set.of("QUEUED", "RUNNING", "SUCCEEDED", "FAILED");
   case "deliveries" -> Set.of("PENDING", "SENT", "DELIVERED", "FAILED", "SKIPPED", "CANCELLED");
   case "health" -> Set.of("UP", "DOWN", "UNKNOWN", "OUT_OF_SERVICE");
   case "media" -> Set.of("PENDING", "CLEAN", "REJECTED", "FAILED");
   default -> throw new ApplicationValidationException("Unsupported operational source");
  };
  String filter = status == null ? "" : status.trim();
  if (!filter.isEmpty() && !states.contains(filter)) throw new ApplicationValidationException("Unsupported operational status");
  long offset = (long) page * size;
  List<OperationalRecord> items;
  long total;
  if (kind.equals("jobs")) { items = knowledge.listOperations(filter, size, offset); total = knowledge.countOperations(filter); }
  else if (kind.equals("deliveries")) { items = notifications.listOperations(filter, size, offset); total = notifications.countOperations(filter); }
  else if (kind.equals("health")) { var all=health.snapshot().stream().filter(row -> filter.isEmpty() || row.status().equals(filter)).toList(); total=all.size(); items=all.stream().skip(offset).limit(size).toList(); }
  else { var all = media.scanSummary(filter); total = all.size(); items = all.stream().skip(offset).limit(size).toList(); }
  return new OperationalPage(items, total, page, size, (int) Math.ceil((double) total / size), Instant.now(clock));
 }
}
