package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.common.exception.ErrorResponse;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.MealPlanReferenceDetail;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.MealPlanReferenceSummary;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.time.Instant;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/nutrition/meal-plans")
public class NutritionMealPlanReferenceController {

    private final NutritionMealPlanReferencePort referencePort;
    private final NutritionReferenceMealTimeService mealTimes;

    public NutritionMealPlanReferenceController(NutritionMealPlanReferencePort referencePort, NutritionReferenceMealTimeService mealTimes) {
        this.referencePort = referencePort;
        this.mealTimes = mealTimes;
    }

    @PatchMapping("/{planId}/meal-times")
    public MealPlanReferenceDetail editMealTimes(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID planId,
            @RequestBody NutritionReferenceMealTimeService.Edit input) {
        return mealTimes.edit(actor(jwt), planId, input);
    }

    @GetMapping
    public List<MealPlanReferenceSummary> listOwnedMealPlanReferences(@AuthenticationPrincipal Jwt jwt) {
        return referencePort.listOwnedReferences(actor(jwt));
    }

    @GetMapping("/{planId}")
    public MealPlanReferenceDetail getOwnedMealPlanReference(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID planId
    ) {
        return referencePort.findOwnedReference(actor(jwt), planId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meal plan reference not found."));
    }

    // Keep this endpoint's intentional 404/401 out of the global generic 500 handler.
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handleReferenceStatus(ResponseStatusException ex) {
        String code = switch (ex.getStatusCode().value()) {
            case 404 -> "NUTRITION_MEAL_PLAN_NOT_FOUND";
            case 409 -> "NUTRITION_MEAL_PLAN_CONFLICT";
            case 400 -> "NUTRITION_MEAL_PLAN_INVALID";
            case 403 -> "FORBIDDEN";
            default -> "UNAUTHORIZED";
        };
        return ResponseEntity.status(ex.getStatusCode()).body(ErrorResponse.of(
                code, ex.getReason(), Instant.now(), RequestIdHolder.get()));
    }

    private static UUID actor(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required.");
        }
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid subject.");
        }
    }
}
