package com.fitnesscoaching.platform.modules.ai.application.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** Conversational input only; never invents allergy clearance or nutrient targets. */
final class MealPlanChatPreferences {
    private MealPlanChatPreferences() {}
    private static final Pattern NONE = Pattern.compile("(?:không|ko)\\s+(?:có\\s+)?(?:bị\\s+)?dị\\s+ứng(?:\\s+thực\\s+phẩm)?(?:\\s+nào)?(?=\\s*(?:[.;,\\n]|$))|no (?:food )?allergies(?=\\s*(?:[.;,\\n]|$))");
    private static final Pattern ALLERGY = Pattern.compile("(?:dị\\s+ứng|allergic to)\\s*(?:với\\s+)?([^.;\\n]+)");
    private static final Pattern AVOID = Pattern.compile("(?:không\\s+(?:muốn\\s+)?ăn|kiêng|tránh|bỏ|loại\\s+bỏ)\\s+([^.;\\n]+)");
    private static final Pattern ALLOW = Pattern.compile("(?:ăn\\s+lại|có\\s+thể\\s+ăn|ăn\\s+được|không\\s+(?:cần\\s+)?kiêng)\\s+([^.;\\n]+)");
    private static final Map<String, String> ALIASES = Map.ofEntries(
            Map.entry("thịt heo", "pork"), Map.entry("thịt lợn", "pork"),
            Map.entry("thịt bò", "beef"), Map.entry("thịt gà", "chicken"),
            Map.entry("đậu phộng", "peanut"), Map.entry("lạc", "peanut"),
            Map.entry("hải sản", "seafood"), Map.entry("tôm", "shrimp"),
            Map.entry("sữa", "milk"), Map.entry("trứng", "egg"), Map.entry("cá", "fish"));

    static Map<String, Object> fromProfile(Map<?, ?> profile) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String key : List.of("allergies", "foodRestrictions", "dietaryPreferences")) {
            Object value = profile.get(key);
            result.put(key, value instanceof List<?> values ? new ArrayList<>(values) : new ArrayList<>());
        }
        String status = String.valueOf(profile.get("allergyStatus"));
        result.put("noAllergiesReported", Boolean.TRUE.equals(profile.get("noAllergiesReported"))
                || "NONE_DECLARED_EXPLICITLY".equals(status) || "NONE_REPORTED".equals(status));
        return result;
    }

    static boolean isReply(String text) {
        String s = normalized(text);
        return s.contains("dị ứng") || s.contains("không ăn") || s.contains("kiêng") || s.contains("ưu tiên")
                || s.contains("ăn chay") || s.contains("đổi") || s.contains("thay") || s.contains("bỏ ")
                || s.contains("thích ăn") || s.contains("giàu protein") || s.contains("ít ")
                || s.contains("allerg") || s.contains("thực đơn")
                || s.equals("tiếp tục") || s.equals("thử lại")
                || s.matches("(?:hãy )?đ[ềể] xuất(?: cho tôi)?[.!]?");
    }

    static boolean isShortAllergyAnswer(String text) {
        String s = normalized(text);
        return s.equals("không") || s.equals("không có") || ALIASES.containsKey(s) || ALIASES.containsValue(s);
    }

    static String expandAllergyAnswer(String text) {
        String s = normalized(text);
        return s.equals("không") || s.equals("không có") ? "Tôi không có dị ứng thực phẩm" : "Tôi dị ứng với " + text;
    }

    static Map<String, Object> merge(String text, Map<?, ?> previous) {
        Map<String, Object> result = fromProfile(previous);
        List<String> allergies = strings(result.get("allergies"));
        List<String> restrictions = strings(result.get("foodRestrictions"));
        List<String> preferences = strings(result.get("dietaryPreferences"));
        String s = normalized(text);
        if (NONE.matcher(s).find()) {
            allergies.clear();
            result.put("noAllergiesReported", true);
        }
        // Remove the negative declaration before looking for positive allergy statements.
        String positiveText = NONE.matcher(s).replaceAll("").replaceAll("(?:nhưng|,|và) *(?=không (?:bị )?dị ứng )",";");
        var declared = ALLERGY.matcher(positiveText);
        while (declared.find()) {
            if (positiveText.substring(0, declared.start()).matches("(?s).*(?:không|chưa|ko)\\s+(?:có\\s+)?(?:bị\\s+)?$")) continue;
            addFoods(allergies, declared.group(1));
            result.put("noAllergiesReported", false);
        }
        var allow = ALLOW.matcher(s);
        while (allow.find()) {
            List<String> permitted = new ArrayList<>();
            addFoods(permitted, allow.group(1));
            restrictions.removeIf(v -> permitted.stream().anyMatch(p -> p.equalsIgnoreCase(v)));
        }
        var avoid = AVOID.matcher(ALLOW.matcher(s).replaceAll(""));
        while (avoid.find()) addFoods(restrictions, avoid.group(1));
        // Keep the complete request as untrusted preferences, including constraints outside the dictionaries.
        // Split at word boundaries to respect the existing per-item contract; never truncate instructions.
        StringBuilder chunk = new StringBuilder();
        for (String word : text.trim().split("\\s+")) {
            if (chunk.length() + word.length() + 1 > 80 && !chunk.isEmpty()) {
                add(preferences, chunk.toString()); chunk.setLength(0);
            }
            if (!chunk.isEmpty()) chunk.append(' ');
            chunk.append(word);
        }
        if (!chunk.isEmpty()) add(preferences, chunk.toString());
        result.put("allergies", allergies);
        result.put("foodRestrictions", restrictions);
        result.put("dietaryPreferences", preferences);
        return result;
    }

    private static void addFoods(List<String> values, String text) {
        for (String food : text.split(",| và | hoặc ")) {
            String value = food.replaceFirst("\\s+(?:nhưng|ưu tiên|tôi muốn|hãy)\\b.*$", "").trim();
            if (value.isEmpty()) continue;
            add(values, value);
            ALIASES.forEach((label, alias) -> { if (value.equals(label)) add(values, alias); });
        }
    }
    private static void add(List<String> values, String value) {
        if (values.stream().noneMatch(v -> v.equalsIgnoreCase(value))) values.add(value);
    }
    private static List<String> strings(Object value) {
        return value instanceof List<?> values ? new ArrayList<>(values.stream().map(String::valueOf).toList()) : new ArrayList<>();
    }
    private static String normalized(String value) {
        return Normalizer.normalize(value, Normalizer.Form.NFC).toLowerCase(Locale.ROOT).trim();
    }
}
