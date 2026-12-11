package com.fitnesscoaching.platform.common.concurrency;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class SubjectSourceLockTest {

    @Test
    void failsClosedWhenCalledWithoutActiveTransaction() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        NamedParameterJdbcTemplate namedJdbc = mock(NamedParameterJdbcTemplate.class);
        UUID studentId = UUID.randomUUID();
        UUID exerciseId = UUID.randomUUID();

        assertThatThrownBy(() -> SubjectSourceLock.lockStudentSources(jdbc, studentId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");

        assertThatThrownBy(() -> SubjectSourceLock.lockStudentSources(namedJdbc, studentId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");

        assertThatThrownBy(() -> SubjectSourceLock.lockCatalogExercisesShared(jdbc, List.of(exerciseId)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");

        assertThatThrownBy(() -> SubjectSourceLock.lockCatalogExerciseExclusive(jdbc, exerciseId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");

        verifyNoInteractions(jdbc, namedJdbc);
    }
}
