package com.fitnesscoaching.platform.modules.auth.adapter.out.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface OneTimeTokenJpaRepository extends JpaRepository<OneTimeTokenEntity, UUID> {

    Optional<OneTimeTokenEntity> findFirstByUserIdAndPurposeAndConsumedAtIsNullOrderByCreatedAtDesc(
            UUID userId, String purpose);

    @Modifying
    @Query("UPDATE OneTimeTokenEntity t SET t.consumedAt = :now WHERE t.userId = :userId AND t.purpose = :purpose AND t.consumedAt IS NULL")
    void invalidate(UUID userId, String purpose, Instant now);

    @Modifying
    @Query(value = """
            UPDATE fitness.one_time_tokens
               SET failed_attempts = failed_attempts + 1,
                   consumed_at = CASE WHEN failed_attempts >= 4 THEN CAST(:now AS timestamptz) ELSE consumed_at END
             WHERE id = :id AND consumed_at IS NULL
            """, nativeQuery = true)
    void recordFailure(UUID id, Instant now);

    long countByUserIdAndPurposeAndCreatedAtAfter(UUID userId, String purpose, Instant since);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE OneTimeTokenEntity t SET t.consumedAt = :currentTime WHERE t.id = :id AND t.consumedAt IS NULL AND t.expiresAt > :currentTime")
    int consumeToken(@Param("id") UUID id, @Param("currentTime") Instant currentTime);
}
