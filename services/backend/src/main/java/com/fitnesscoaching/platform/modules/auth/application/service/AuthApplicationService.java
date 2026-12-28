package com.fitnesscoaching.platform.modules.auth.application.service;

import tools.jackson.databind.ObjectMapper;
import com.fitnesscoaching.platform.modules.auth.application.port.in.PasswordResetUseCase;
import com.fitnesscoaching.platform.modules.auth.application.port.out.RefreshTokenPort;
import com.fitnesscoaching.platform.common.exception.EmailAlreadyRegisteredException;
import com.fitnesscoaching.platform.common.exception.InvalidOrExpiredTokenException;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.audit.SecurityEventRecord;
import com.fitnesscoaching.platform.modules.auth.application.port.in.ConfirmEmailCommand;
import com.fitnesscoaching.platform.modules.auth.application.port.in.ConfirmEmailUseCase;
import com.fitnesscoaching.platform.modules.auth.application.port.in.RegisterUserCommand;
import com.fitnesscoaching.platform.modules.auth.application.port.in.RegisterUserResult;
import com.fitnesscoaching.platform.modules.auth.application.port.in.RegisterUserUseCase;
import com.fitnesscoaching.platform.modules.auth.application.port.out.OneTimeTokenPort;
import com.fitnesscoaching.platform.modules.auth.application.port.out.UserAccountPort;
import com.fitnesscoaching.platform.modules.auth.application.port.out.VerificationEmailPort;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.auth.domain.OneTimeTokenRecord;
import com.fitnesscoaching.platform.modules.auth.domain.UserAccountRecord;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import com.fitnesscoaching.platform.modules.auth.domain.TokenGenerator;
import com.fitnesscoaching.platform.modules.auth.domain.TokenHasher;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;

@Service
@Transactional
public class AuthApplicationService implements RegisterUserUseCase, ConfirmEmailUseCase, PasswordResetUseCase {

    private static final Logger log = LoggerFactory.getLogger(AuthApplicationService.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Duration TOKEN_EXPIRY_DURATION = Duration.ofMinutes(5);
    private static final String DEFAULT_TOKEN_ERROR_MESSAGE = "The verification token is invalid, expired, or has already been used.";

    private final UserAccountPort userAccountPort;
    private final OneTimeTokenPort oneTimeTokenPort;
    private final RefreshTokenPort refreshTokens;
    private final PasswordEncoder passwordEncoder;
    private final VerificationEmailPort verificationEmailPort;
    private final AuditService auditService;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final Counter emailDeliveryFailureCounter;

    public AuthApplicationService(
            UserAccountPort userAccountPort,
            OneTimeTokenPort oneTimeTokenPort,
            PasswordEncoder passwordEncoder,
            VerificationEmailPort verificationEmailPort,
            AuditService auditService,
            ObjectMapper objectMapper,
            Clock clock,
            RefreshTokenPort refreshTokens,
            MeterRegistry meterRegistry
    ) {
        this.userAccountPort = userAccountPort;
        this.oneTimeTokenPort = oneTimeTokenPort;
        this.passwordEncoder = passwordEncoder;
        this.verificationEmailPort = verificationEmailPort;
        this.auditService = auditService;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.refreshTokens = refreshTokens;
        this.emailDeliveryFailureCounter = Counter.builder("auth.email.verification.delivery.failures")
                .description("Count of failed post-commit email verification deliveries")
                .register(meterRegistry);
    }

    @Override
    public RegisterUserResult register(RegisterUserCommand command) {
        String normalizedEmail = command.email().trim().toLowerCase(Locale.ROOT);

        if (userAccountPort.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new EmailAlreadyRegisteredException("Email is already registered.");
        }

        String passwordHash = passwordEncoder.encode(command.password());
        Instant now = clock.instant();

        String preferredLocale = StringUtils.hasText(command.preferredLocale())
                ? command.preferredLocale().trim()
                : "vi-VN";
        String timezone = StringUtils.hasText(command.timezone())
                ? command.timezone().trim()
                : "Asia/Ho_Chi_Minh";

        UserAccountRecord pendingUser = UserAccountRecord.newPendingUser(
                normalizedEmail,
                passwordHash,
                command.displayName().trim(),
                preferredLocale,
                timezone,
                now
        );

        UserAccountRecord savedUser;
        try {
            savedUser = userAccountPort.saveAndFlush(pendingUser);
        } catch (DataIntegrityViolationException e) {
            log.warn("Database constraint conflict during user registration for email: {}", maskEmail(normalizedEmail));
            throw new EmailAlreadyRegisteredException("Email is already registered.");
        }

        String rawToken = issueCode(savedUser, now, null, OneTimeTokenRecord.PURPOSE_EMAIL_VERIFICATION);

        // Mandatory Audit & Security logging (structured JSON, non-swallowed exceptions)
        String auditMetadataJson = serializeJson(Map.of("email", savedUser.email()));

        auditService.recordSecurityEvent(SecurityEventRecord.builder()
                .userId(savedUser.id())
                .eventType("USER_REGISTRATION")
                .severity("INFO")
                .detailsJson(auditMetadataJson)
                .occurredAt(now)
                .build());

        auditService.recordAudit(AuditRecord.builder()
                .actorUserId(savedUser.id())
                .actorRole("USER")
                .action("USER_REGISTERED")
                .targetType("USER")
                .targetId(savedUser.id())
                .requestId(RequestIdHolder.getAsUuid())
                .metadataJson(auditMetadataJson)
                .occurredAt(now)
                .build());

        // Dispatch verification email ONLY after the transaction commits successfully
        dispatchAfterCommit(savedUser.email(), rawToken, false);

        return new RegisterUserResult(
                savedUser.id(),
                savedUser.email(),
                savedUser.displayName(),
                savedUser.status(),
                savedUser.preferredLocale(),
                savedUser.timezone(),
                savedUser.emailVerifiedAt(),
                savedUser.createdAt()
        );
    }

    private String issueCode(UserAccountRecord user, Instant now, String previousHash, String purpose) {
        String code;
        do {
            code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        } while (previousHash != null && passwordEncoder.matches(code, previousHash));
        oneTimeTokenPort.saveAndFlush(OneTimeTokenRecord.newCode(
                purpose, user.id(), passwordEncoder.encode(code), now.plus(TOKEN_EXPIRY_DURATION), now));
        return code;
    }

    @Override
    public void resendVerification(String email) {
        userAccountPort.lockPendingByEmail(email.trim().toLowerCase(Locale.ROOT))
                .ifPresent(user -> rotateCode(user, false));
    }

    @Override
    public void requestPasswordReset(String email) {
        userAccountPort.lockVerifiedByEmail(email.trim().toLowerCase(Locale.ROOT))
                .ifPresent(user -> rotateCode(user, true));
    }

    // Caller holds the account lock. Cooldowns and attempts are separate for each purpose.
    private void rotateCode(UserAccountRecord user, boolean reset) {
        Instant now = clock.instant();
        String purpose = reset ? OneTimeTokenRecord.PURPOSE_PASSWORD_RESET : OneTimeTokenRecord.PURPOSE_EMAIL_VERIFICATION;
        if (oneTimeTokenPort.countIssuedSince(user.id(), purpose, now.minusSeconds(60)) > 0
                || oneTimeTokenPort.countIssuedSince(user.id(), purpose, now.minus(Duration.ofHours(1))) >= 5) {
            return;
        }
        String previousHash = oneTimeTokenPort.findLatestUnused(user.id(), purpose)
                .map(OneTimeTokenRecord::tokenHash).orElse(null);
        oneTimeTokenPort.invalidate(user.id(), purpose, now);
        String token = issueCode(user, now, previousHash, purpose);
        auditService.recordSecurityEvent(SecurityEventRecord.builder()
                .userId(user.id())
                .eventType(reset ? "PASSWORD_RESET_REQUESTED" : "EMAIL_VERIFICATION_REQUESTED")
                .severity("INFO").detailsJson("{}").occurredAt(now).build());
        dispatchAfterCommit(user.email(), token, reset);
    }

    // Commit only the failed attempt. Activation and audit failures still roll back together.
    private static final class WrongCode extends InvalidOrExpiredTokenException {
        WrongCode() { super(DEFAULT_TOKEN_ERROR_MESSAGE); }
    }

    @Override
    @Transactional(noRollbackFor = WrongCode.class)
    public void confirmEmail(ConfirmEmailCommand command) {
        UserAccountRecord user = userAccountPort.lockPendingByEmail(command.email().trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE));
        Instant now = clock.instant();
        consumeCode(user, OneTimeTokenRecord.PURPOSE_EMAIL_VERIFICATION, command.otp(), now);

        // Conditional atomic account activation: only transitions from PENDING_VERIFICATION to ACTIVE.
        // Never reactivates SUSPENDED, DISABLED, DELETION_PENDING, or DELETED accounts.
        int activatedRows = userAccountPort.activatePendingUser(user.id(), now);
        if (activatedRows == 0) {
            log.warn("Email confirmation rejected: account {} is not in PENDING_VERIFICATION status", user.id());
            throw new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE);
        }

        // Mandatory Audit & Security logging (structured JSON)
        String verificationDetailsJson = serializeJson(Map.of("verifiedAt", now.toString()));

        auditService.recordSecurityEvent(SecurityEventRecord.builder()
                .userId(user.id())
                .eventType("EMAIL_VERIFICATION_SUCCESS")
                .severity("INFO")
                .detailsJson(verificationDetailsJson)
                .occurredAt(now)
                .build());

        auditService.recordAudit(AuditRecord.builder()
                .actorUserId(user.id())
                .actorRole("USER")
                .action("EMAIL_VERIFIED")
                .targetType("USER")
                .targetId(user.id())
                .requestId(RequestIdHolder.getAsUuid())
                .metadataJson(verificationDetailsJson)
                .occurredAt(now)
                .build());
    }

    private void consumeCode(UserAccountRecord user, String purpose, String otp, Instant now) {
        OneTimeTokenRecord token = oneTimeTokenPort.findLatestUnused(user.id(), purpose)
                .orElseThrow(() -> new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE));
        if (token.consumedAt() != null || !token.expiresAt().isAfter(now)) {
            throw new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE);
        }
        if (!passwordEncoder.matches(otp, token.tokenHash())) {
            oneTimeTokenPort.recordFailure(token.id(), now);
            throw new WrongCode();
        }

        // Atomic token consumption requiring consumedAt IS NULL AND expiresAt > now
        int consumedRows = oneTimeTokenPort.consumeToken(token.id(), now);
        if (consumedRows == 0) {
            throw new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE);
        }
    }

    @Override
    @Transactional(noRollbackFor = WrongCode.class)
    public String verifyResetCode(String email, String otp) {
        UserAccountRecord user = userAccountPort.lockVerifiedByEmail(email.trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE));
        Instant now = clock.instant();
        consumeCode(user, OneTimeTokenRecord.PURPOSE_PASSWORD_RESET, otp, now);
        String grant = TokenGenerator.generateSecureToken();
        String purpose = OneTimeTokenRecord.PURPOSE_RESET_GRANT;
        oneTimeTokenPort.invalidate(user.id(), purpose, now);
        oneTimeTokenPort.saveAndFlush(OneTimeTokenRecord.newCode(
                purpose, user.id(), TokenHasher.sha256Hex(grant), now.plus(TOKEN_EXPIRY_DURATION), now));
        return grant;
    }

    @Override
    public void resetPassword(String email, String resetToken, String newPassword) {
        UserAccountRecord user = userAccountPort.lockVerifiedByEmail(email.trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE));
        Instant now = clock.instant();
        String hashOfGrant = TokenHasher.sha256Hex(resetToken);
        OneTimeTokenRecord grant = oneTimeTokenPort.findLatestUnused(user.id(), OneTimeTokenRecord.PURPOSE_RESET_GRANT)
                .filter(record -> record.tokenHash().equals(hashOfGrant))
                .orElseThrow(() -> new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE));
        // Consumption, credential change and session revocation commit in the same transaction.
        if (oneTimeTokenPort.consumeToken(grant.id(), now) != 1) {
            throw new InvalidOrExpiredTokenException(DEFAULT_TOKEN_ERROR_MESSAGE);
        }
        oneTimeTokenPort.invalidate(user.id(), OneTimeTokenRecord.PURPOSE_PASSWORD_RESET, now);
        String hash = passwordEncoder.encode(newPassword);
        int count = refreshTokens.revokeActiveForUser(user.id(), now, "PASSWORD_RESET");
        userAccountPort.resetPassword(user.id(), hash, now, count);
        auditService.recordSecurityEvent(SecurityEventRecord.builder()
                .userId(user.id()).eventType("PASSWORD_RESET_SUCCESS").severity("INFO")
                .detailsJson("{}").occurredAt(now).build());
        auditService.recordAudit(AuditRecord.builder()
                .actorUserId(user.id()).actorRole("USER").action("PASSWORD_RESET")
                .targetType("USER").targetId(user.id()).requestId(RequestIdHolder.getAsUuid())
                .metadataJson("{}").occurredAt(now).build());
    }

    private void dispatchAfterCommit(String recipientEmail, String code, boolean reset) {
        Runnable delivery = () -> {
            try {
                if (reset) verificationEmailPort.sendPasswordResetEmail(recipientEmail, code);
                else verificationEmailPort.sendVerificationEmail(recipientEmail, code);
            } catch (Exception e) {
                emailDeliveryFailureCounter.increment();
                log.warn("EMAIL DELIVERY FAILED for recipient: {}.", maskEmail(recipientEmail));
            }
        };
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    delivery.run();
                }
            });
        } else {
            delivery.run();
        }
    }

    private String serializeJson(Object object) {
        try {
            return objectMapper.writeValueAsString(object);
        } catch (Exception e) {
            log.error("Failed to serialize audit metadata to JSON", e);
            throw new IllegalStateException("Failed to serialize audit metadata to JSON", e);
        }
    }

    private String maskEmail(String email) {
        if (email == null || !email.contains("@")) {
            return "***";
        }
        int atIndex = email.indexOf('@');
        String name = email.substring(0, atIndex);
        String domain = email.substring(atIndex);
        if (name.length() <= 2) {
            return name.charAt(0) + "***" + domain;
        }
        return name.charAt(0) + "***" + name.charAt(name.length() - 1) + domain;
    }
}
