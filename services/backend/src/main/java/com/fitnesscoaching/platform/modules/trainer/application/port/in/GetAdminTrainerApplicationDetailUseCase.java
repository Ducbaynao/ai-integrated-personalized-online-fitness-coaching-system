package com.fitnesscoaching.platform.modules.trainer.application.port.in;

import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;

import java.util.UUID;

public interface GetAdminTrainerApplicationDetailUseCase {

    boolean hasCurrentCoach(UUID adminUserId, UUID studentId);

    TrainerApplication getApplicationDetail(UUID adminUserId, UUID applicationId);

    java.util.List<com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplicationHistory> getApplicationHistory(UUID adminUserId, UUID applicationId);
}
