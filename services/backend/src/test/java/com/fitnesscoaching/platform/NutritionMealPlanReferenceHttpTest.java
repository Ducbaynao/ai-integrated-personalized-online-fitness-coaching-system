package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.GlobalExceptionHandler;
import com.fitnesscoaching.platform.modules.nutrition.NutritionMealPlanReferenceController;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class NutritionMealPlanReferenceHttpTest {
    @Test
    void inaccessibleReferenceIs404ThroughControllerAdviceAndDoesNotDiscloseContent() throws Exception {
        UUID otherActor = UUID.randomUUID();
        UUID savedId = UUID.randomUUID();
        var port = mock(NutritionMealPlanReferencePort.class);
        when(port.findOwnedReference(otherActor, savedId)).thenReturn(Optional.empty());
        Jwt jwt = Jwt.withTokenValue("test").header("alg", "none").subject(otherActor.toString())
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        var mvc = MockMvcBuilders.standaloneSetup(new NutritionMealPlanReferenceController(port,
                mock(com.fitnesscoaching.platform.modules.nutrition.NutritionReferenceMealTimeService.class)))
                .setControllerAdvice(new GlobalExceptionHandler(Clock.systemUTC()))
                .setCustomArgumentResolvers(new HandlerMethodArgumentResolver() {
                    public boolean supportsParameter(MethodParameter parameter) { return parameter.getParameterType() == Jwt.class; }
                    public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer container,
                                                  NativeWebRequest request, WebDataBinderFactory binder) { return jwt; }
                }).build();
        mvc.perform(get("/api/v1/nutrition/meal-plans/" + savedId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("errorCode").value("NUTRITION_MEAL_PLAN_NOT_FOUND"))
                .andExpect(jsonPath("days").doesNotExist());
        verify(port).findOwnedReference(otherActor, savedId);
    }
}
