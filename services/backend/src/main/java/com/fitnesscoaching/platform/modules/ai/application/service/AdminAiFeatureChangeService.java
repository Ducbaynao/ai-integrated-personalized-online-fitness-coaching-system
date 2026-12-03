package com.fitnesscoaching.platform.modules.ai.application.service;
import com.fitnesscoaching.platform.modules.ai.application.port.in.ChangeAdminAiFeatureCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiFeatureControlUseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiFeatureFlagRepository;
import com.fitnesscoaching.platform.modules.administration.application.port.in.AdminStepUpUseCase;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserPermissionQuery;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.common.exception.ContentConflictException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.Objects;
import java.util.UUID;
@Service
public class AdminAiFeatureChangeService {
 private final AiFeatureControlUseCase control;
 private final AiFeatureFlagRepository flags;
 private final AdminStepUpUseCase stepUp;
 private final UserAccountStatusQuery accounts;
 private final UserRoleQuery roles;
 private final UserPermissionQuery permissions;
 public AdminAiFeatureChangeService(AiFeatureControlUseCase control, AiFeatureFlagRepository flags,
   AdminStepUpUseCase stepUp, UserAccountStatusQuery accounts, UserRoleQuery roles, UserPermissionQuery permissions) {
  this.control = control; this.flags = flags; this.stepUp = stepUp; this.accounts = accounts; this.roles = roles; this.permissions = permissions;
 }
 public AiFeatureControlUseCase.AiFeatureStatusDto read(UUID actor) { authorize(actor); return control.getF01Status(); }
 @Transactional
 public AiFeatureControlUseCase.AiFeatureStatusDto change(UUID actor, ChangeAdminAiFeatureCommand request) {
  authorize(actor);
  flags.lockChanges();
  var current = control.getF01Status();
  if (!Objects.equals(request.expectedEnabled(), current.enabled()) || !Objects.equals(request.expectedUpdatedAt(), current.updatedAt()))
   throw new ContentConflictException("Configuration changed. Reload and review before confirming again.");
  if (Objects.equals(request.enabled(), current.enabled())) throw new ContentConflictException("Configuration already has the requested state.");
  stepUp.resolveOrVerifyStepUp(actor, "SYSTEM_CONFIG_MANAGE", request.stepUpPassword(), request.stepUpAuthenticationId());
  return control.setF01Enabled(actor, request.enabled(), request.reason());
 }
 private void authorize(UUID actor) {
  if (actor == null || accounts.getAccountStatus(actor).orElse(null) != AccountStatus.ACTIVE
    || !roles.hasActiveRole(actor, "ADMIN") || !permissions.hasActivePermission(actor, "SYSTEM_CONFIG_MANAGE"))
   throw new AccessDeniedException("Active administrator with SYSTEM_CONFIG_MANAGE required");
 }
}
