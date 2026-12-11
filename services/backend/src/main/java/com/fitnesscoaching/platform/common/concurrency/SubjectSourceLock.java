package com.fitnesscoaching.platform.common.concurrency;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Collection;
import java.util.Comparator;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Shared transaction-scoped PostgreSQL advisory locks:
 * <ul>
 *   <li>{@code wf-src:{studentId}}: exclusive per-student fence between domain source writers and {@code PLAN_RANGE_CREATE} ACCEPT.</li>
 *   <li>{@code ex-cat:{exerciseId}}: shared/exclusive per-exercise fence between {@code PLAN_RANGE_CREATE} ACCEPT (shared) and Admin Catalog writers (exclusive).</li>
 * </ul>
 * <p>Global lock acquisition order:
 * {@code users FOR SHARE -> student_profiles FOR NO KEY UPDATE -> wf-src:{studentId} -> ex-cat:{exerciseId} (sorted) -> domain-specific locks}.
 * Fails closed if called without an active Spring transaction.</p>
 */
public final class SubjectSourceLock {

    private SubjectSourceLock() {
    }

    private static void requireActiveTransaction(String lockName) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("SubjectSourceLock requires an active transaction for " + lockName);
        }
    }

    public static void lockStudentSources(JdbcTemplate jdbc, UUID studentId) {
        if (jdbc == null || studentId == null) {
            return;
        }
        String key = "wf-src:" + studentId;
        requireActiveTransaction(key);
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text, 0))", key);
    }

    public static void lockStudentSources(NamedParameterJdbcTemplate jdbc, UUID studentId) {
        if (jdbc == null || studentId == null) {
            return;
        }
        String key = "wf-src:" + studentId;
        requireActiveTransaction(key);
        jdbc.queryForList(
                "SELECT pg_advisory_xact_lock(hashtextextended(:lockKey, 0))",
                Map.of("lockKey", key)
        );
    }

    public static void lockCatalogExercisesShared(JdbcTemplate jdbc, Collection<UUID> exerciseIds) {
        if (jdbc == null || exerciseIds == null || exerciseIds.isEmpty()) {
            return;
        }
        var sorted = exerciseIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted(Comparator.comparing(UUID::toString))
                .toList();
        if (sorted.isEmpty()) {
            return;
        }
        requireActiveTransaction("ex-cat-shared");
        for (UUID exerciseId : sorted) {
            jdbc.queryForList(
                    "SELECT pg_advisory_xact_lock_shared(hashtextextended(?::text, 0))",
                    "ex-cat:" + exerciseId
            );
        }
    }

    public static void lockCatalogExerciseExclusive(JdbcTemplate jdbc, UUID exerciseId) {
        if (jdbc == null || exerciseId == null) {
            return;
        }
        String key = "ex-cat:" + exerciseId;
        requireActiveTransaction(key);
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text, 0))", key);
    }
}
