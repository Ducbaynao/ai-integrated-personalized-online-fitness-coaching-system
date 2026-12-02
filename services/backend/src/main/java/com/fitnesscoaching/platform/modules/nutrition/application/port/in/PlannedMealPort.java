package com.fitnesscoaching.platform.modules.nutrition.application.port.in;
import java.util.*;
import java.time.*;
import java.math.BigDecimal;
public interface PlannedMealPort {
 record Meal(UUID id,String name,String food,String time,BigDecimal kcal) {}
 record LibraryMeal(int dayOffset,Meal meal) {}
 void saveLibrary(UUID library,List<LibraryMeal> rows);
 List<LibraryMeal> readLibrary(UUID library);
 List<Meal> read(UUID student,LocalDate date,String timezone);
 void replace(UUID student,UUID actor,LocalDate date,String timezone,UUID revision,List<Meal> meals);
}
