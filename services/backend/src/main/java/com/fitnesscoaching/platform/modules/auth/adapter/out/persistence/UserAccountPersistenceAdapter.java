package com.fitnesscoaching.platform.modules.auth.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.auth.application.port.out.UserAccountPort;
import com.fitnesscoaching.platform.modules.auth.domain.UserAccountRecord;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Component
public class UserAccountPersistenceAdapter implements UserAccountPort {

    private final UserAccountJpaRepository repository;
    private final JdbcTemplate jdbc;

    public UserAccountPersistenceAdapter(UserAccountJpaRepository repository, JdbcTemplate jdbc) {
        this.repository = repository;
        this.jdbc = jdbc;
    }

    @Override
    public Optional<UserAccountRecord> findByEmailIgnoreCase(String email) {
        return repository.findByEmailIgnoreCase(email).map(this::toRecord);
    }

    @Override
    public Optional<UserAccountRecord> lockPendingByEmail(String email) {
        return repository.lockPendingByEmail(email).map(this::toRecord);
    }

    @Override
    public boolean existsByEmailIgnoreCase(String email) {
        return repository.existsByEmailIgnoreCase(email);
    }

    @Override
    public UserAccountRecord saveAndFlush(UserAccountRecord userRecord) {
        UserAccountEntity entity = toEntity(userRecord);
        UserAccountEntity saved = repository.saveAndFlush(entity);
        return toRecord(saved);
    }

    @Override
    public Optional<UserAccountRecord> findById(UUID id) {
        return repository.findById(id).map(this::toRecord);
    }

    @Override
    public Optional<AccountStatus> lockStatusForSessionIssue(UUID id) {
        // JDBC avoids returning a previously hydrated JPA entity after waiting for a concurrent status writer.
        // The caller's transaction holds this shared lock through refresh rotation.
        return jdbc.query("SELECT status FROM fitness.users WHERE id = ? FOR SHARE",
                (rs, row) -> AccountStatus.valueOf(rs.getString(1)), id).stream().findFirst();
    }

    @Override
    public int activatePendingUser(UUID userId, Instant now) {
        return repository.activatePendingUser(userId, now);
    }

    @Override
    public int updateLastLoginIfActive(UUID userId, String expectedHash, Instant now) {
        return repository.updateLastLoginIfActive(userId, expectedHash, now);
    }

    @Override
    public Optional<UserAccountRecord> lockVerifiedByEmail(String email) {
        return repository.lockVerifiedByEmail(email).map(this::toRecord);
    }

    @Override
    public void resetPassword(UUID userId, String hash, Instant now, int revokedCount) {
        var timestamp = java.sql.Timestamp.from(now);
        int changed = jdbc.update("""
                UPDATE fitness.users SET password_hash = ?, updated_at = ?
                WHERE id = ? AND status = 'ACTIVE' AND email_verified_at IS NOT NULL
                """, hash, timestamp, userId);
        if (changed != 1) throw new IllegalStateException("Password reset account unavailable");
        jdbc.update("""
                INSERT INTO fitness.session_revocation_events
                    (target_user_id, requested_by, revocation_scope, reason, revoked_token_count, occurred_at)
                VALUES (?, ?, 'ALL_SESSIONS', 'PASSWORD_RESET', ?, ?)
                """, userId, userId, revokedCount, timestamp);
    }

    private UserAccountRecord toRecord(UserAccountEntity entity) {
        return new UserAccountRecord(
                entity.getId(),
                entity.getEmail(),
                entity.getPasswordHash(),
                entity.getDisplayName(),
                entity.getStatus(),
                entity.getPreferredLocale(),
                entity.getTimezone(),
                entity.getEmailVerifiedAt(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }

    private UserAccountEntity toEntity(UserAccountRecord record) {
        UserAccountEntity entity = new UserAccountEntity(
                record.email(),
                record.passwordHash(),
                record.displayName(),
                record.preferredLocale(),
                record.timezone(),
                record.status(),
                record.createdAt(),
                record.updatedAt()
        );
        if (record.id() != null) {
            entity.setId(record.id());
        }
        if (record.emailVerifiedAt() != null) {
            entity.setEmailVerifiedAt(record.emailVerifiedAt());
        }
        return entity;
    }
}
