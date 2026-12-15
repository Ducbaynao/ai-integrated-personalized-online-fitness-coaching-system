package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InternalPilotAccessTest {
    @Test
    void onlyCurrentSelfDirectedStudentCanUsePilot() {
        var roles = mock(UserRoleQuery.class);
        UUID student = UUID.randomUUID(), other = UUID.randomUUID();
        var gate = new InternalPilotAccess(true, student.toString(), roles);
        when(roles.getActiveRoles(student)).thenReturn(List.of("STUDENT"), List.of());
        assertDoesNotThrow(() -> gate.check(student, student, "STUDENT", "SELF_DIRECTED"));
        assertThrows(AiRunAccessDeniedException.class, () -> gate.check(student, student, "STUDENT", "SELF_DIRECTED"));
        assertThrows(AiRunAccessDeniedException.class, () -> gate.check(other, other, "STUDENT", "SELF_DIRECTED"));
        assertThrows(AiRunAccessDeniedException.class, () -> gate.check(student, other, "STUDENT", "SELF_DIRECTED"));
        assertThrows(AiRunAccessDeniedException.class, () -> gate.check(student, student, "TRAINER", "SELF_DIRECTED"));
        assertThrows(AiRunAccessDeniedException.class, () -> gate.check(student, student, "STUDENT", "HUMAN_COACH"));
        verify(roles, times(2)).getActiveRoles(student);
    }

    @Test
    void enabledWithoutAccountFailsStartupAndDefaultIsInert() {
        assertThrows(IllegalArgumentException.class, () -> new InternalPilotAccess(true, "", null));
        assertDoesNotThrow(() -> new InternalPilotAccess(false, "", null).check(null, null, null, null));
    }
}
