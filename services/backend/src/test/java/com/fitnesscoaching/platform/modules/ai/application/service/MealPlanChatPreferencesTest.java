package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.assertj.core.api.Assertions.assertThat;

class MealPlanChatPreferencesTest {
    @Test void v24RetainsExplicitAllergyAnswerAfterProviderFailure() {
        var unknown = Map.of("allergyStatus","UNKNOWN","dietaryPreferences",List.of("Tăng cơ"));
        var pending = MealPlanChatPreferences.forRetry(unknown,Map.of("noAllergiesReported",true));
        var retry = MealPlanChatPreferences.fromProfile(pending);
        assertThat(retry.get("noAllergiesReported")).isEqualTo(true);
        assertThat(retry.get("dietaryPreferences")).isEqualTo(List.of("Tăng cơ"));
        assertThat(MealPlanChatPreferences.forRetry(unknown,Map.of()).get("noAllergiesReported")).isEqualTo(false);
        var allergy = MealPlanChatPreferences.forRetry(pending,Map.of("allergies",List.of("peanut")));
        assertThat(allergy.get("noAllergiesReported")).isEqualTo(false);
        assertThat(allergy.get("allergies")).isEqualTo(List.of("peanut"));
    }

    @Test void retryDoesNotBecomeAFoodPreference() {
        var initial = MealPlanChatPreferences.merge("Tăng cơ. Tôi dị ứng với tôm.", Map.of());
        var retry = MealPlanChatPreferences.merge("Thử lại phần ăn", initial);
        assertThat(retry).isEqualTo(initial);
        var corrected = MealPlanChatPreferences.merge("Thử lại phần ăn, tôi dị ứng với đậu phộng.", retry);
        assertThat(corrected.get("allergies").toString()).contains("shrimp", "peanut");
    }

    @Test void recognizesUserGoalsWithoutTreatingNegationsOrAllergyAnswersAsGoals() {
        assertThat(MealPlanChatPreferences.goal("Tôi không muốn giảm cân.")).isNull();
        assertThat(MealPlanChatPreferences.goal("không dị ứng")).isNull();
        assertThat(MealPlanChatPreferences.goal("TANG CO")).isEqualTo("Tăng cơ");
        assertThat(MealPlanChatPreferences.goal("Ăn nhiều chất xơ")).isEqualTo("Nhiều chất xơ");
        assertThat(MealPlanChatPreferences.goal("Không có mục tiêu cụ thể")).isEqualTo("Không có mục tiêu cụ thể");
        assertThat(MealPlanChatPreferences.goal("Thực đơn 2.100 kcal mỗi ngày")).isEqualTo("2.100 kcal");
        assertThat(MealPlanChatPreferences.goalFrom(List.of("Tăng cơ","Giữ cân", "Không có dị ứng"))).isEqualTo("Giữ cân");
    }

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
