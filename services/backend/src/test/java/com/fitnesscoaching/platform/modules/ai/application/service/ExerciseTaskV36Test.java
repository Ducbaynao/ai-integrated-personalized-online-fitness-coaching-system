package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ExerciseTaskV36Test {
    @Test void preventContradictionsInSessionEvidence() {
        var friday = java.time.LocalDate.of(2026,12,25);
        ExerciseEdit.checkSessionEvidence("Thêm bài lúc 10 giờ ngày thứ 6", friday);
        ExerciseEdit.checkSessionEvidence("Thêm bài vào buổi tập thứ 5", friday);
        assertThrows(PlanPatch.Invalid.class, () ->
                ExerciseEdit.checkSessionEvidence("Đừng thêm bài lúc 10 giờ thứ 6", friday));
        assertThrows(PlanPatch.Invalid.class, () ->
                ExerciseEdit.checkSessionEvidence("Thêm bài lúc 10 giờ ngày thứ 5", friday));
    }

    @Test void separateConsentFromEquipment() {
        var rope = new ExerciseTaskV33.Item("2027-01-03","rope","Jump Rope");
        var bar = new ExerciseTaskV33.Item("2027-01-03","bar","Pull Up");
        var one = new ExerciseTaskV33.Preview("id",List.of(rope));
        var both = new ExerciseTaskV33.Preview("id",List.of(rope,bar));
        assertTrue(ExerciseTaskV33.verifiedGear(one,"Đồng ý thêm, tôi có dây nhảy."));
        assertFalse(ExerciseTaskV33.verifiedGear(one,"tôi có dây nhảy"));
        assertFalse(ExerciseTaskV33.verifiedGear(one,"có"));
        assertFalse(ExerciseTaskV33.verifiedGear(one,"đồng ý, tôi chưa có dây nhảy"));
        assertFalse(ExerciseTaskV33.verifiedGear(both,"đồng ý, có xà đơn"));
        assertTrue(ExerciseTaskV33.verifiedGear(both,"đồng ý, có xà đơn và có dây nhảy"));
    }
}
