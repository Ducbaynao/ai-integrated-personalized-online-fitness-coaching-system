package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Dedicated, single-student internal deployment. This switch never enables a provider. */
@Component
final class InternalPilotAccess {
    private final boolean enabled;
    private final UUID student;
    private final UserRoleQuery roles;

    InternalPilotAccess(@Value("${ai.internal-pilot.enabled:false}") boolean enabled,
                        @Value("${ai.internal-pilot.student:}") String student,
                        UserRoleQuery roles) {
        this.enabled = enabled;
        this.student = enabled ? UUID.fromString(student) : null;
        this.roles = roles;
        if (enabled && !this.student.toString().equals(student)) {
            throw new IllegalArgumentException("Expected canonical Pilot student UUID");
        }
    }

    boolean enabled() {
        return enabled;
    }

    void check(UUID actor, UUID subject, String role, String mode) {
        if (enabled && (!student.equals(actor) || !student.equals(subject)
                || !"STUDENT".equals(role) || !"SELF_DIRECTED".equals(mode)
                || !roles.getActiveRoles(actor).contains("STUDENT"))) {
            throw new AiRunAccessDeniedException("Internal Pilot access denied.");
        }
    }
}
