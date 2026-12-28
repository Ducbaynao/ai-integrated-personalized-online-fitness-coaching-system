package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ScopedVietnameseEditTest {
    @Test void combinedClockEditsKeepBothTargetsAndResolveTheNextLunch() {
        var text = PlanIntent.normalize("Dời buổi tập đầu tiên sang 16h, tiện đổi bữa trưa ngày đầu sang 11h30 nhé.");
        assertThat(PlanEditBatch.parse(text, Map.of())).isNull();
        var batch = PlanEditBatch.parse(PlanEditBatch.normalizeClocks(text), Map.of());
        assertThat(batch).isNotNull();
        assertThat(SessionReschedule.parse(batch.workout()).clock().strip()).isEqualTo("16h");
        assertThat(batch.meal()).isEqualTo("đổi bữa trưa ngày 1 sang 11h30");
        assertThat(batch.day()).isNull(); // ordinal workout and calendar day must be compared against the draft
        var start = LocalDate.of(2026,12,31);
        var lunch = new LinkedHashMap<String,Object>(Map.of("mealSlot","LUNCH","mealId","lunch","suggestedTime","12:00"));
        var meals = Map.of(start.toString(),Map.of("meals",List.of(lunch)));
        assertThat(ScopedPlanEdit.mealTime(batch.meal(),start,meals,null,"11:30")).isTrue();
        var follow = PlanEditBatch.normalizeClocks(PlanIntent.normalize("Bữa trưa hôm đó để lúc 12h45 đi."));
        assertThat(ScopedPlanEdit.requested(follow)).isTrue();
        assertThat(PlanEditBatch.dayOf(PlanEditBatch.resolveDay(follow,Map.of()))).isNull();
        var resolved = PlanEditBatch.resolveDay(follow,Map.of("day",PlanEditBatch.dayOf(batch.meal())));
        assertThat(ScopedPlanEdit.mealTime(resolved,start,meals,null,"12:45")).isTrue();
        assertThat(lunch).containsEntry("time","12:45").doesNotContainKey("suggestedTime");
    }

    @Test void implicitClockEditsNeedExactlyOneValidTimePerTarget() {
        for (var unclear : List.of("bữa trưa hôm đó để lúc 12h45 hay 13h đi.",
                "bữa trưa ngày đầu để lúc 25h", "bữa trưa hôm đó để lúc 12h45 được không?",
                "đừng đổi bữa trưa ngày đầu sang 12h")) {
            assertThat(PlanEditBatch.normalizeClocks(unclear)).isEqualTo(unclear);
        }
    }

    @Test void replacementInvalidatesOldEvidenceAndKeepsReferenceForFollowUps() {
        var start = LocalDate.of(2026,12,31);
        var item = new LinkedHashMap<String,Object>(Map.of("sequenceNumber",1,"itemId","tofu",
                "foodNameQuery","Đậu phụ","quantity",100,"basis","GRAM","catalogFoodId","old",
                "computedNutrients",Map.of("energyKcal",95)));
        var meal = new LinkedHashMap<String,Object>(Map.of("mealSlot","LUNCH","mealId","lunch","items",List.of(item)));
        var days = Map.of(start.toString(),Map.of("meals",List.of(meal)));
        var ref = new HashMap<String,Object>();
        assertThat(ScopedMealEdit.edit("đổi món đậu phụ trong bữa trưa ngày 1 sang 180g đậu phụ nướng",
                start,days,ref,Map.of())).isTrue();
        assertThat(item).doesNotContainKeys("catalogFoodId","computedNutrients")
                .containsEntry("foodNameQuery","đậu phụ nướng");
        var next = new HashMap<String,Object>();
        assertThat(ScopedMealEdit.edit("tăng khẩu phần lên 220g",start,days,next,ref)).isTrue();
        assertThat(item.get("quantity").toString()).isEqualTo("220");
        assertThat(ScopedMealEdit.edit("bớt 30g",start,days,new HashMap<>(),next)).isTrue();
        for (var invalid : List.of("giảm xuống 200g","giảm 190g","bớt 400g","giảm 0g")) {
            assertThat(ScopedMealEdit.edit(invalid,start,days,new HashMap<>(),next)).isFalse();
        }
        assertThat(item.get("quantity").toString()).isEqualTo("190");
        assertThat(ScopedMealEdit.edit("thêm 10g nữa",start,days,new HashMap<>(),Map.of())).isFalse();
    }
}
