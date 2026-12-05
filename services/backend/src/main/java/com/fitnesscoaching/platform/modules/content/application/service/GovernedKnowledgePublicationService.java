package com.fitnesscoaching.platform.modules.content.application.service;
import com.fitnesscoaching.platform.modules.content.application.port.in.PublishAdminKnowledgeCommand;
import com.fitnesscoaching.platform.modules.content.application.port.in.ContentLifecycleUseCase;
import com.fitnesscoaching.platform.modules.content.application.port.out.KnowledgeVersionRepository;
import com.fitnesscoaching.platform.modules.administration.application.port.in.AdminStepUpUseCase;
import com.fitnesscoaching.platform.modules.user.application.port.in.*;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.audit.*;
import com.fitnesscoaching.platform.common.exception.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.security.access.AccessDeniedException;
import tools.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
@Service
public class GovernedKnowledgePublicationService {
 private final ContentLifecycleUseCase lifecycle; private final KnowledgeVersionRepository versions;
 private final AdminStepUpUseCase stepUp; private final UserAccountStatusQuery accounts;
 private final UserRoleQuery roles; private final UserPermissionQuery permissions;
 private final AuditService audit; private final ObjectMapper json; private final Clock clock;
 public GovernedKnowledgePublicationService(ContentLifecycleUseCase lifecycle, KnowledgeVersionRepository versions,
  AdminStepUpUseCase stepUp, UserAccountStatusQuery accounts, UserRoleQuery roles, UserPermissionQuery permissions,
  AuditService audit, ObjectMapper json, Clock clock) {
  this.lifecycle=lifecycle;this.versions=versions;this.stepUp=stepUp;this.accounts=accounts;this.roles=roles;
  this.permissions=permissions;this.audit=audit;this.json=json;this.clock=clock;
 }
 @Transactional
 public void publish(UUID actor, UUID versionId, PublishAdminKnowledgeCommand request) {
  if(actor==null || accounts.getAccountStatus(actor).orElse(null)!=AccountStatus.ACTIVE || !roles.hasActiveRole(actor,"ADMIN") || !permissions.hasActivePermission(actor,"KNOWLEDGE_PUBLISH"))
   throw new AccessDeniedException("Active administrator with KNOWLEDGE_PUBLISH required");
  var version=versions.findByIdForUpdate(versionId).orElseThrow(()->new ContentNotFoundException("Knowledge version not found"));
  if(!java.util.Objects.equals(version.contentHash(),request.expectedContentHash())) throw new ContentConflictException("Knowledge content changed. Review the current version before publishing.");
  UUID authentication=stepUp.resolveOrVerifyStepUp(actor,"KNOWLEDGE_PUBLISH",request.stepUpPassword(),request.stepUpAuthenticationId());
  lifecycle.publishVersion(actor,versionId);
  audit.recordAudit(AuditRecord.builder().actorUserId(actor).actorRole("ADMIN").action("ADMIN_KNOWLEDGE_PUBLICATION")
   .targetType("KNOWLEDGE_VERSION").targetId(versionId).metadataJson(json.writeValueAsString(Map.of("reason",request.reason().trim(),"stepUpAuthenticationId",authentication.toString())))
   .occurredAt(Instant.now(clock)).build());
 }
}
