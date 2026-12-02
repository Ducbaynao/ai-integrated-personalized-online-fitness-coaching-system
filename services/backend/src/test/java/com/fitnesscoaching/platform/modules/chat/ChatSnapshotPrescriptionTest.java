package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.assertThat;

class ChatSnapshotPrescriptionTest {
    private WorkoutDayPort.Exercise exercise(WorkoutDayPort.Prescription prescription) {
        return new WorkoutDayPort.Exercise(null,"Exercise",0,"reps",0,null,prescription);
    }
    @Test void retainsRepRangesAndDoesNotManufactureUnknownSetsOrDuration() {
        var value=exercise(new WorkoutDayPort.Prescription(null,10,12,null));
        assertThat(ChatSnapshotSource.prescriptionText(value)).isEqualTo("10–12 lần");
        assertThat(ChatSnapshotSource.prescriptionText(exercise(new WorkoutDayPort.Prescription(3,null,null,30))))
                .isEqualTo("3 hiệp · 30 giây");
        assertThat(ChatSnapshotSource.prescriptionText(exercise(new WorkoutDayPort.Prescription(null,null,null,null)))).isEmpty();
        assertThat(ChatSnapshotSource.prescriptionText(exercise(new WorkoutDayPort.Prescription(null,0,0,null)))).isEqualTo("0 lần");
    }
    @Test void internalProjectionKeepsExistingPlannerJsonShape() {
        var json=JsonMapper.builder().build();
        var legacy=new WorkoutDayPort.Exercise(null,"Exercise",0,"reps",0,null);
        var enriched=exercise(new WorkoutDayPort.Prescription(null,10,12,null));
        assertThat(json.writeValueAsString(enriched)).isEqualTo(json.writeValueAsString(legacy));
    }
}
