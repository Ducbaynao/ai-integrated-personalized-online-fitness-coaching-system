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
public interface UserAccountJpaRepository extends JpaRepository<UserAccountEntity, UUID> {

    @Query(value = "SELECT * FROM fitness.users WHERE email = :email", nativeQuery = true)
    Optional<UserAccountEntity> findByEmailIgnoreCase(@Param("email") String email);

    @Query(value = "SELECT * FROM fitness.users WHERE email = :email AND status = 'PENDING_VERIFICATION' FOR UPDATE", nativeQuery = true)
    Optional<UserAccountEntity> lockPendingByEmail(@Param("email") String email);

    @Query(value = "SELECT EXISTS(SELECT 1 FROM fitness.users WHERE email = :email)", nativeQuery = true)
    boolean existsByEmailIgnoreCase(@Param("email") String email);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE fitness.users SET status = 'ACTIVE', email_verified_at = :now, updated_at = :now WHERE id = :userId AND status = 'PENDING_VERIFICATION'", nativeQuery = true)
    int activatePendingUser(@Param("userId") UUID userId, @Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
            UPDATE fitness.users SET last_login_at = GREATEST(last_login_at, :now),
                                     updated_at = GREATEST(updated_at, :now)
            WHERE id = :userId AND status = 'ACTIVE' AND password_hash = :expectedHash
            """, nativeQuery = true)
    int updateLastLoginIfActive(UUID userId, String expectedHash, Instant now);

    @Query(value = """
            SELECT * FROM fitness.users WHERE email = :email AND status = 'ACTIVE'
                AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL FOR UPDATE
            """, nativeQuery = true)
    Optional<UserAccountEntity> lockVerifiedByEmail(String email);
}
