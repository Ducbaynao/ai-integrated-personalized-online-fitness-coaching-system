package com.fitnesscoaching.platform.modules.coaching.application.port.in;

import java.util.UUID;

public interface TrainerPromotionUseCase {
    record Impact(boolean hasCoach, boolean hasPendingInvitations) {}
    Impact impact(UUID student);
    void finishStudentCoaching(UUID student);
}
