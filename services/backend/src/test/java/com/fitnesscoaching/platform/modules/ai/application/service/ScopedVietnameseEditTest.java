package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ScopedVietnameseEditTest {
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
