package com.fitnesscoaching.platform.modules.nutrition;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Local wall clocks. Reading a reference never confirms or persists a suggestion. */
public final class MealTimeSuggestions {
    private MealTimeSuggestions() {}
    private static final Pattern DAY = Pattern.compile(
            "(?:ngày|day)\\s+(?:thứ\\s+)?(\\d{1,3})(?![\\d/-])", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern REQUEST = Pattern.compile(
            "(sáng|trưa|phụ|tối|breakfast|lunch|snack|dinner)\\s*(?:lúc|vào|at|:)?\\s*([01]?\\d|2[0-3])\\s*(?::([0-5]\\d)|(?:h|giờ)\\s*([0-5]\\d)?)(?!\\d)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static String slot(String text) {
        String value = text.toLowerCase(Locale.ROOT);
        if (value.contains("sáng") || value.contains("breakfast")) return "BREAKFAST";
        if (value.contains("trưa") || value.contains("lunch")) return "LUNCH";
        if (value.contains("tối") || value.contains("dinner")) return "DINNER";
        return "SNACK";
    }

    private static boolean clock(Object value) {
        return value instanceof String s && s.matches("(?:[01]\\d|2[0-3]):[0-5]\\d");
    }

    public static List<Map<String, Object>> suggest(List<Map<String, Object>> source, List<String> preferences) {
        return suggest(source, preferences, 1);
    }

    public static List<Map<String, Object>> suggest(List<Map<String, Object>> source, List<String> preferences, int dayNumber) {
        Map<String, List<String>> requested = new HashMap<>();
        if (preferences != null) for (String text : preferences) {
            var days = DAY.matcher(text);
            int offset = 0;
            int specificDay = 0;
            while (days.find()) {
                if (specificDay == 0 || specificDay == dayNumber) collect(text.substring(offset, days.start()), requested);
                specificDay = Integer.parseInt(days.group(1));
                offset = days.end();
            }
            if (specificDay == 0 || specificDay == dayNumber) collect(text.substring(offset), requested);
        }
        return allocate(source, requested, Set.of());
    }

    private static void collect(String text, Map<String, List<String>> requested) {
        var matcher = REQUEST.matcher(text);
        Map<String, List<String>> turn = new HashMap<>();
        while (matcher.find()) {
            String minute = matcher.group(3) != null ? matcher.group(3) : matcher.group(4);
            int hour = Integer.parseInt(matcher.group(2));
            String key = slot(matcher.group(1));
            if (matcher.group(3) == null && hour >= 1 &&
                    ((key.equals("DINNER") && hour <= 10) || (key.equals("LUNCH") && hour <= 3))) hour += 12;
            turn.computeIfAbsent(key, k -> new ArrayList<>())
                    .add(LocalTime.of(hour, minute == null ? 0 : Integer.parseInt(minute)).toString());
        }
        requested.putAll(turn);
    }

    public static List<Map<String, Object>> aroundWorkouts(List<Map<String, Object>> source, Set<String> reserved) {
        return allocate(source, Map.of(), reserved);
    }

    private static List<Map<String, Object>> allocate(List<Map<String, Object>> source,
            Map<String, List<String>> requested, Set<String> reserved) {
        List<Map<String, Object>> meals = new ArrayList<>();
        Set<String> used = new HashSet<>(reserved);
        for (var raw : source) {
            Map<String, Object> meal = new LinkedHashMap<>(raw);
            if (!(meal.get("mealId") instanceof String id) || id.isBlank()) meal.put("mealId", "meal-" + meals.size());
            if (clock(meal.get("time"))) {
                used.add((String) meal.get("time"));
                meal.remove("suggestedTime");
                if (!"EDITED".equals(meal.get("timeStatus"))) meal.put("timeStatus", "CONFIRMED");
            }
            meals.add(meal);
        }
        // Reserve explicit preferences before filling gaps, without reordering meal IDs.
        for (var meal : meals) {
            if (clock(meal.get("time"))) continue;
            String key = slot(String.valueOf(meal.get("mealSlot")));
            var choices = requested.get(key);
            Object preferred = choices != null && !choices.isEmpty() ? choices.removeFirst() : meal.get("suggestedTime");
            meal.remove("time");
            meal.remove("suggestedTime");
            meal.put("timeStatus", "SUGGESTED");
            if (clock(preferred) && used.add((String) preferred)) meal.put("suggestedTime", preferred);
        }
        for (var meal : meals) {
            if (clock(meal.get("time")) || clock(meal.get("suggestedTime"))) continue;
            LocalTime time = switch (slot(String.valueOf(meal.get("mealSlot")))) {
                case "BREAKFAST" -> LocalTime.of(7, 0);
                case "LUNCH" -> LocalTime.NOON;
                case "DINNER" -> LocalTime.of(19, 30);
                default -> LocalTime.of(15, 30);
            };
            int attempts = 0;
            while (!used.add(time.toString())) {
                if (++attempts >= 48) throw new IllegalArgumentException("Quá nhiều bữa trong ngày.");
                time = time.plusMinutes(30);
            }
            meal.put("suggestedTime", time.toString());
        }
        return meals;
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> forRead(Map<String, Object> days) {
        var result = new LinkedHashMap<>(days);
        days.forEach((date, value) -> {
            if (value instanceof Map<?, ?> raw && raw.get("meals") instanceof List<?> meals) {
                var day = new LinkedHashMap<>((Map<String, Object>) raw);
                day.put("meals", suggest((List<Map<String, Object>>) meals, List.of()));
                result.put(date, day);
            }
        });
        return result;
    }
}
