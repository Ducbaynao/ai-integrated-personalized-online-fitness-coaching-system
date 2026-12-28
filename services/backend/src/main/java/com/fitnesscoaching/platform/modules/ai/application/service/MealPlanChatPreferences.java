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
    static final String GOAL_QUESTION = "Bạn muốn thực đơn hỗ trợ mục tiêu gì? Ví dụ giảm mỡ, tăng cơ, giữ cân hoặc ăn cân bằng.";
    private static final Pattern GOAL = Pattern.compile(
            "\\b(giam (?:mo|can|beo)|tang (?:co|can)|giu (?:can|dang)|duy tri(?: can nang| can| voc dang)?"
            + "|siet co|an (?:lanh manh|can bang|healthy)|can bang|eat clean|tang suc ben|giu co|(?:an )?(?:giau|nhieu) (?:dam|protein|chat xo)"
            + "|(?:\\d{1,2}[., ]?\\d{3}|\\d{3})\\s*(?:kcal|calo|calories))\\b");

    static String goal(String text) {
        String s = Normalizer.normalize(normalized(text), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").replace('đ','d');
        if (s.endsWith("?") && !s.contains("thuc don")) return null;
        if (s.matches("(?:khong co muc tieu(?: cu the)?|an binh thuong|khong yeu cau|tuy ban|bo qua)[.!]?"))
            return "Không có mục tiêu cụ thể";
        var match = GOAL.matcher(s);
        String goal = null;
        while (match.find()) {
            if (s.substring(0,match.start()).matches("(?s).*(?:khong|ko|chua)(?: muon| can| phai| the)?\\s+$")) continue;
            String value = match.group();
            goal = switch (value) {
                case "giam mo", "giam beo" -> "Giảm mỡ";
                case "giam can" -> "Giảm cân";
                case "tang co" -> "Tăng cơ";
                case "tang can" -> "Tăng cân";
                case "tang suc ben" -> "Tăng sức bền";
                case "giu co" -> "Giữ cơ";
                case "siet co" -> "Siết cơ";
                case "giu dang", "giu can", "duy tri", "duy tri can", "duy tri can nang", "duy tri voc dang" -> "Giữ cân";
                case "an lanh manh", "an healthy", "eat clean" -> "Ăn lành mạnh";
                case "an can bang", "can bang" -> "Ăn cân bằng";
                case "an giau chat xo", "nhieu chat xo", "giau chat xo", "an nhieu chat xo" -> "Nhiều chất xơ";
                default -> value.endsWith("dam") || value.endsWith("protein") ? "Giàu đạm" : value;
            };
        }
        return goal;
    }

    static String goalFrom(List<String> preferences) {
        for (int i=preferences.size()-1;i>=0;i--) {
            String goal = goal(preferences.get(i));
            if (goal != null) return goal;
        }
        return null;
    }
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

    // Retain only the already parsed request fields in this draft, never in the user profile.
    static Map<String,Object> forRetry(Map<?,?> prior, Map<String,Object> patch) {
        var data = fromProfile(PlanReply.merge(fromProfile(prior), patch));
        if (data.get("allergies") instanceof List<?> allergies && !allergies.isEmpty())
            data.put("noAllergiesReported",false);
        return data;
    }

    static boolean reminder(String text) {
        return PlanAvailability.fold(text).matches(
                "(?:(?:toi|minh|em) )?(?:(?:da )?(?:noi|bao|yeu cau|nho) )?"
                + "(?:(?:len|tao|lap|lam|them|bo sung|co) )?(?:ca |luon )?(?:phan an|thuc don|menu)"
                + "(?: (?:dau|ma|nua|di|nhe|nha|co|roi|luon|cho toi))*[.!]*");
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

    // A denial is meaningful only in reply to the outstanding allergy question.
    static boolean denial(String text) {
        return PlanAvailability.fold(text).strip().matches(
                "(?:(?:da|minh|toi|em) )?(?:khong|ko|k|khum|hong|khong co|ko co|k co|khum co|hong co|khong bi)"
                + "(?: (?:dau|gi|a|nha|nhe|het|ca|ban)){0,3}[.!]*");
    }

    static boolean isShortAllergyAnswer(String text) {
        String s=normalized(text);
        return denial(text) || ALIASES.containsKey(s) || ALIASES.containsValue(s);
    }

    static String expandAllergyAnswer(String text) {
        return denial(text) ? "Tôi không có dị ứng thực phẩm" : "Tôi dị ứng với " + text;
    }

    static void remember(Map<String,Object> target,String preference) {
        var items=strings(target.get("dietaryPreferences"));
        String current=goal(preference);
        if (current!=null) items.removeIf(item -> item.equalsIgnoreCase(String.valueOf(goal(item))));
        add(items,preference);
        target.put("dietaryPreferences",List.copyOf(items));
    }

    static void capture(Map<String,Object> values,String text) {
        String goal=goal(text);
        if (goal!=null && !text.contains("?") && !text.equals("bỏ qua")) remember(values,goal);
        for (String clause:text.split("[,;.!?\\n]")) {
            String note=clause.strip();
            if (note.length()<=80 && note.matches("(?U).*(?:chỉ ăn |thích ăn |ưu tiên |ăn chay|ăn uống |hạn chế ăn |ít dầu|ít đường|ít mỡ|không thích ăn ).*"))
                remember(values,note);
        }
    }

    static Map<String, Object> merge(String text, Map<?, ?> previous) {
        Map<String, Object> result = fromProfile(previous);
        // A standalone retry is a control command. Keep any accompanying corrections.
        if (reminder(text) || normalized(text).matches("(?:hãy )?thử lại(?: phần ăn| thực đơn| phần thực đơn)?[.!]?")) {
            return result;
        }
        List<String> allergies = strings(result.get("allergies"));
        List<String> restrictions = strings(result.get("foodRestrictions"));
        List<String> preferences = strings(result.get("dietaryPreferences"));
        String s = normalized(text).replaceAll("(?U)\\b(?:k|ko|khum|hong) (?=(?:có |bị )*dị ứng|ăn )","không ");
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
        // A goal such as "giữ cân" can straddle the per-item length boundary.
        // Read the complete utterance before relying on independently parsed fragments.
        String expressed=goal(text);
        if (expressed!=null && !expressed.equals(goalFrom(preferences)) && !text.contains("?"))
            add(preferences,expressed);
        result.put("allergies", allergies);
        result.put("foodRestrictions", restrictions);
        result.put("dietaryPreferences", preferences);
        return result;
    }

    private static void addFoods(List<String> values, String text) {
        for (String food : text.split(",| và | hoặc ")) {
            // Stop at the next instruction, retaining even an unfamiliar food before it.
            String value = food.strip().replaceFirst("(?U)(?:^|\\s+)(?:nhưng|ưu tiên|tôi muốn|hãy|"
                    + "\\d+ (?:ngày|tuần|buổi|phút)|không (?:dị ứng|chấn thương)|tập ở|mục tiêu|"
                    + "tăng cơ|giảm cân|tập tay không)\\b.*$", "").strip();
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
