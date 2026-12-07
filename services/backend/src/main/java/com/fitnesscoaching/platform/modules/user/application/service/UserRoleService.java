package com.fitnesscoaching.platform.modules.user.application.service;

import com.fitnesscoaching.platform.common.exception.SystemRoleNotFoundException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserPermissionQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleUseCase;
import com.fitnesscoaching.platform.modules.user.domain.RoleActivationResult;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Service
@Transactional
public class UserRoleService implements UserRoleUseCase, UserRoleQuery, UserAccountStatusQuery, UserPermissionQuery, AccountErasureFence {

    private final JdbcTemplate jdbcTemplate;

    public UserRoleService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    @Transactional(readOnly = true)
    public boolean isActiveWithoutErasure(UUID userId) {
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.users u WHERE u.id=? AND u.status='ACTIVE'
                  AND NOT EXISTS(SELECT 1 FROM fitness.account_erasure_requests r WHERE r.user_id=u.id))
                """, Boolean.class, userId));
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> activeUserIdsWithoutErasure(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        UUID[] array = userIds.stream().filter(java.util.Objects::nonNull).distinct().toArray(UUID[]::new);
        if (array.length == 0) {
            return Set.of();
        }
        List<UUID> active = jdbcTemplate.query("""
                SELECT u.id
                FROM fitness.users u
                WHERE u.id = ANY(?)
                  AND u.status = 'ACTIVE'
                  AND NOT EXISTS (SELECT 1 FROM fitness.account_erasure_requests r WHERE r.user_id = u.id)
                """, (rs, rowNum) -> rs.getObject("id", UUID.class), (Object) array);
        return new LinkedHashSet<>(active);
    }

    @Override
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public boolean lockActiveWithoutErasure(UUID userId) {
        jdbcTemplate.query("SELECT id FROM fitness.users WHERE id=? FOR SHARE",
                rs -> { while (rs.next()) { /* conflicts with cutoff's FOR NO KEY UPDATE */ } }, userId);
        return isActiveWithoutErasure(userId);
    }

    @Override
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public boolean lockCleanupAuthorized(UUID userId, UUID requestId) {
        jdbcTemplate.query("SELECT id FROM fitness.users WHERE id=? FOR SHARE",
                rs -> { while (rs.next()) { /* caller holds the erasure request lease/hold fence */ } }, userId);
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.users u JOIN fitness.account_erasure_requests r ON r.user_id=u.id
                  WHERE u.id=? AND r.id=? AND u.status='DISABLED')
                """, Boolean.class, userId, requestId));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<AccountStatus> getAccountStatus(UUID userId) {
        List<String> results = jdbcTemplate.query(
                "SELECT status FROM fitness.users WHERE id = ?",
                (rs, rowNum) -> rs.getString("status"),
                userId
        );
        if (results.isEmpty()) {
            return Optional.empty();
        }
        String statusStr = results.get(0);
        return Optional.ofNullable(statusStr != null ? AccountStatus.valueOf(statusStr) : null);
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, AccountStatus> getAccountStatuses(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Map.of();
        }
        UUID[] array = userIds.stream().filter(java.util.Objects::nonNull).distinct().toArray(UUID[]::new);
        if (array.length == 0) {
            return Map.of();
        }
        Map<UUID, AccountStatus> result = new LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT id, status FROM fitness.users WHERE id = ANY(?)",
                rs -> {
                    UUID id = rs.getObject("id", UUID.class);
                    String s = rs.getString("status");
                    if (s != null) {
                        result.put(id, AccountStatus.valueOf(s));
                    }
                },
                (Object) array
        );
        return result;
    }

    @Override
    @Transactional(readOnly = true)
    public boolean isAccountSessionValid(UUID userId, Instant tokenIssuedAt) {
        if (userId == null) {
            return false;
        }
        List<AccountSessionValidationRow> rows = jdbcTemplate.query(
                """
                SELECT u.status,
                       (SELECT MAX(sre.occurred_at)
                        FROM fitness.session_revocation_events sre
                        WHERE sre.target_user_id = u.id AND sre.revocation_scope = 'ALL_SESSIONS') AS last_revoked_at
                FROM fitness.users u
                WHERE u.id = ?
                """,
                (rs, rowNum) -> new AccountSessionValidationRow(
                        rs.getString("status"),
                        rs.getTimestamp("last_revoked_at")
                ),
                userId
        );

        if (rows.isEmpty()) {
            return false;
        }

        AccountSessionValidationRow row = rows.get(0);
        if (!"ACTIVE".equals(row.status())) {
            return false;
        }

        if (row.lastRevokedAt() != null && tokenIssuedAt != null) {
            long tokenMs = tokenIssuedAt.toEpochMilli();
            long revokedMs = row.lastRevokedAt().getTime();
            if (tokenMs <= revokedMs) {
                return false;
            }
        }

        return true;
    }

    @Override
    @Transactional(readOnly = true)
    public List<String> getActiveRoles(UUID userId) {
        if (userId == null) {
            return List.of();
        }
        return jdbcTemplate.query(
                """
                SELECT r.code
                FROM fitness.user_roles ur
                JOIN fitness.roles r ON r.id = ur.role_id
                WHERE ur.user_id = ? AND ur.revoked_at IS NULL
                ORDER BY r.code ASC
                """,
                (rs, rowNum) -> rs.getString("code"),
                userId
        );
    }

    private record AccountSessionValidationRow(String status, Timestamp lastRevokedAt) {}

    @Override
    @Transactional(readOnly = true)
    public boolean hasActiveRole(UUID userId, String roleCode) {
        List<Timestamp> results = jdbcTemplate.query(
                """
                SELECT ur.revoked_at
                FROM fitness.user_roles ur
                JOIN fitness.roles r ON r.id = ur.role_id
                WHERE ur.user_id = ? AND r.code = ?
                """,
                (rs, rowNum) -> rs.getTimestamp("revoked_at"),
                userId,
                roleCode
        );

        if (results.isEmpty()) {
            return false;
        }

        return results.get(0) == null;
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> usersWithActiveRole(Collection<UUID> userIds, String roleCode) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        UUID[] array = userIds.stream().filter(java.util.Objects::nonNull).distinct().toArray(UUID[]::new);
        if (array.length == 0) {
            return Set.of();
        }
        List<UUID> matched = jdbcTemplate.query("""
                SELECT DISTINCT ur.user_id
                FROM fitness.user_roles ur
                JOIN fitness.roles r ON r.id = ur.role_id
                WHERE ur.user_id = ANY(?)
                  AND r.code = ?
                  AND ur.revoked_at IS NULL
                """, (rs, rowNum) -> rs.getObject("user_id", UUID.class), array, roleCode);
        return new LinkedHashSet<>(matched);
    }

    @Override
    public void lockTrainerCapability(UUID userId) {
        // NO KEY UPDATE still serializes account/role writers while remaining compatible
        // with the KEY SHARE locks acquired by coaching audit/history foreign keys.
        jdbcTemplate.query("SELECT id FROM fitness.users WHERE id = ? FOR NO KEY UPDATE",
                rs -> { while (rs.next()) { /* hold through caller transaction */ } }, userId);
        jdbcTemplate.query("""
                SELECT ur.user_id FROM fitness.user_roles ur
                JOIN fitness.roles r ON r.id = ur.role_id
                WHERE ur.user_id = ? AND r.code = 'TRAINER' FOR NO KEY UPDATE OF ur
                """, rs -> { while (rs.next()) { /* hold through caller transaction */ } }, userId);
    }

    @Override
    @Transactional(readOnly = true)
    public List<String> getEffectivePermissions(UUID userId) {
        return jdbcTemplate.query(
                """
                SELECT DISTINCT p.code
                FROM fitness.users u
                JOIN fitness.user_roles ur ON ur.user_id = u.id
                JOIN fitness.role_permissions rp ON rp.role_id = ur.role_id
                JOIN fitness.permissions p ON p.id = rp.permission_id
                WHERE u.id = ?
                  AND u.status = 'ACTIVE'::fitness.account_status
                  AND ur.revoked_at IS NULL
                ORDER BY p.code ASC
                """,
                (rs, rowNum) -> rs.getString("code"),
                userId
        );
    }

    @Override
    public RoleActivationResult activateRole(UUID userId, String roleCode, UUID assignedBy) {
        List<Short> roleIds = jdbcTemplate.query(
                "SELECT id FROM fitness.roles WHERE code = ?",
                (rs, rowNum) -> rs.getShort("id"),
                roleCode
        );

        if (roleIds.isEmpty()) {
            throw new SystemRoleNotFoundException("System role '" + roleCode + "' does not exist.");
        }
        Short roleId = roleIds.get(0);

        List<Timestamp> existingAssignments = jdbcTemplate.query(
                "SELECT revoked_at FROM fitness.user_roles WHERE user_id = ? AND role_id = ?",
                (rs, rowNum) -> rs.getTimestamp("revoked_at"),
                userId,
                roleId
        );

        if (!existingAssignments.isEmpty()) {
            Timestamp revokedAt = existingAssignments.get(0);
            if (revokedAt != null) {
                return RoleActivationResult.REVOKED;
            }
            return RoleActivationResult.ALREADY_ACTIVE;
        }

        int rowsAffected = jdbcTemplate.update(
                """
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                VALUES (?, ?, ?, now())
                ON CONFLICT (user_id, role_id) DO NOTHING
                """,
                userId,
                roleId,
                assignedBy
        );

        List<Timestamp> statusAfterInsert = jdbcTemplate.query(
                "SELECT revoked_at FROM fitness.user_roles WHERE user_id = ? AND role_id = ?",
                (rs, rowNum) -> rs.getTimestamp("revoked_at"),
                userId,
                roleId
        );

        if (statusAfterInsert.isEmpty()) {
            throw new IllegalStateException("Failed to activate role '" + roleCode + "' for user: " + userId);
        }

        if (statusAfterInsert.get(0) != null) {
            return RoleActivationResult.REVOKED;
        }

        return rowsAffected > 0 ? RoleActivationResult.ASSIGNED : RoleActivationResult.ALREADY_ACTIVE;
    }
}
