package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.assertj.core.api.Assertions.assertThat;

class MealPlanChatPreferencesTest {
    @Test void distinguishesUnknownFromExplicitNoneAndPreservesFreeTextAndCustomFoods() {
        var unknown = MealPlanChatPreferences.merge("Đề xuất thực đơn. Ưu tiên cá, ít dầu và dễ nấu", Map.of());
        assertThat(unknown.get("noAllergiesReported")).isEqualTo(false);
        assertThat((List<?>) unknown.get("allergies")).isEmpty();
        assertThat(String.valueOf(unknown.get("dietaryPreferences"))).contains("Ưu tiên cá");
        var explicit = MealPlanChatPreferences.merge("Tôi không có dị ứng. Không ăn thịt heo và nấm kim châm. Ưu tiên cá", unknown);
        assertThat(explicit.get("noAllergiesReported")).isEqualTo(true);
        assertThat((List<String>) explicit.get("foodRestrictions")).contains("thịt heo", "pork", "nấm kim châm");
        var allergic = MealPlanChatPreferences.merge("Tôi dị ứng với đậu phộng và tôm", explicit);
        assertThat(allergic.get("noAllergiesReported")).isEqualTo(false);
        assertThat((List<String>) allergic.get("allergies")).contains("đậu phộng", "peanut", "tôm", "shrimp");
        assertThat((List<String>) allergic.get("foodRestrictions")).contains("pork");
        var permitted = MealPlanChatPreferences.merge("Tôi có thể ăn thịt heo. Ưu tiên món rẻ hơn", allergic);
        assertThat((List<String>) permitted.get("foodRestrictions")).doesNotContain("thịt heo", "pork");
        assertThat((List<String>) permitted.get("allergies")).contains("peanut", "shrimp");
    }
    @Test void retainsVerifiedNegativeDeclarationFromSerializedProfileAndDoesNotTurnGreetingIntoReply() {
        var selection = MealPlanChatPreferences.fromProfile(Map.of("allergyStatus", "NONE_DECLARED_EXPLICITLY", "allergies", List.of()));
        assertThat(selection.get("noAllergiesReported")).isEqualTo(true);
        assertThat(MealPlanChatPreferences.isReply("xin chào")).isFalse();
        assertThat(MealPlanChatPreferences.isReply("Đổi thực đơn, ưu tiên món dễ nấu")).isTrue();
        var partialNegative = MealPlanChatPreferences.merge("Tôi không dị ứng với tôm", Map.of());
        assertThat(partialNegative.get("noAllergiesReported")).isEqualTo(false);
        assertThat((List<?>) partialNegative.get("allergies")).isEmpty();
    }
}
