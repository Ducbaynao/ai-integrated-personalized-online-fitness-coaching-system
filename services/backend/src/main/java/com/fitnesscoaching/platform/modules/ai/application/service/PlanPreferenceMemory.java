package com.fitnesscoaching.platform.modules.ai.application.service;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;

/** Opt-in only. No health facts, availability assumptions or messages in reusable preferences. */
record PlanPreferenceMemory(int sessions, int minutes, String profile) {
    PlanPreferenceMemory(int sessions, int minutes) { this(sessions,minutes,null); }

    static boolean enabled19() {
        return Boolean.parseBoolean(System.getenv("AI_AGENT_V19_ENABLED"));
    }

    private static final Pattern PROFILE = Pattern.compile(
        "(?:ghi nho|nho giup minh) (?:tap )?([1-7]) buoi(?:/| moi )tuan,? ([0-9]{2,3}) phut(?:/buoi| moi buoi)?"
        + ", (giam can|tang co|giam mo), ([01][0-9]|2[0-3])[:h]([0-5][0-9]), (tai nha khong dung cu|phong gym)"
        + "(?:, (mon hap|rau xanh|bua sang nhe|mon viet))?[.!]?");
    static PlanPreferenceMemory extended(String input) {
        if (input==null || input.length()>200) return null;
        var text=java.text.Normalizer.normalize(input.toLowerCase(Locale.ROOT),java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}","").replace('đ','d').strip().replaceAll("\\s+"," ");
        var match=PROFILE.matcher(text);
        if (!match.matches()) return null;
        int minutes=Integer.parseInt(match.group(2));
        if (minutes<15 || minutes>180 || Integer.parseInt(match.group(4))*60+
                Integer.parseInt(match.group(5))+minutes>1440) return null;
        return new PlanPreferenceMemory(Integer.parseInt(match.group(1)),minutes,
            String.join("|",match.group(3),match.group(4)+":"+match.group(5),match.group(6),
                java.util.Objects.toString(match.group(7),"")));
    }

    private static String food(String key) {
        return switch(key) {
            case "mon hap" -> "món hấp";
            case "rau xanh" -> "rau xanh";
            case "bua sang nhe" -> "bữa sáng nhẹ";
            case "mon viet" -> "món Việt";
            default -> "";
        };
    }

    Map<String,Object> supply19(Map<String,Object> explicit, boolean workout, boolean meals) {
        var result=new LinkedHashMap<>(workout ? supply(explicit) : explicit);
        if (profile==null) return result;
        var parts=profile.split("\\|",-1);
        if (parts.length!=4) return result;
        boolean gain="tang co".equals(parts[0]);
        if (workout) {
            if (!explicit.containsKey("dietaryPreferences")) result.putIfAbsent("temporaryGoal",gain?"MUSCLE_GAIN":"WEIGHT_LOSS");
            result.putIfAbsent("preferredTime",parts[1]);
            if (java.util.Collections.disjoint(explicit.keySet(),java.util.Set.of(
                    "trainingLocation","bodyweightOnly","equipment","excludedEquipment","allowBodyweight"))) {
                boolean home=parts[2].startsWith("tai nha");
                result.put("trainingLocation",home?"HOME":"GYM");
                if (home) {
                    result.put("bodyweightOnly",true);
                    result.put("allowBodyweight",true);
                }
            }
        }
        if (meals && !explicit.containsKey("dietaryPreferences") && !explicit.containsKey("temporaryGoal")) {
            var notes=new java.util.ArrayList<String>();
            notes.add(gain?"Tăng cơ":"Giảm cân");
            if (!food(parts[3]).isEmpty() && !explicit.containsKey("foodRestrictions") && !explicit.containsKey("allergies"))
                notes.add(food(parts[3]));
            result.put("dietaryPreferences",java.util.List.copyOf(notes));
        }
        return result;
    }

    static final String SCHEMA = "workout-preference-v1";
    private static final Pattern WRITE = Pattern.compile(
            "(?U)(?:hãy |bạn )?(?:ghi nhớ|nhớ)(?: giúp (?:mình|tôi))?(?: cho (?:lần sau|các lần sau))?[, :]+" +
            "(?:(?:mình|tôi) )?(?:muốn )?(?:tập )?([1-7]) buổi\\s*(?:/|mỗi |một )?tuần[, ]+" +
            "(?:mỗi buổi )?([0-9]{2,3}) phút(?:/buổi| mỗi buổi)?[.!]*");
    static final PlanPreferenceMemory FORGET = new PlanPreferenceMemory(0,0);

    static PlanPreferenceMemory parse(String input) {
        String s=input.toLowerCase(Locale.ROOT).strip().replaceAll("\\s+"," ");
        if (s.matches("(?:hãy )?(?:xóa|xoá|quên) (?:ghi nhớ|sở thích|tùy chọn) (?:lịch )?tập(?: luyện)?[.!]*"))
            return FORGET;
        var m=WRITE.matcher(s);
        if (!m.matches()) return null;
        int minutes=Integer.parseInt(m.group(2));
        return minutes<15 || minutes>180 ? null : new PlanPreferenceMemory(Integer.parseInt(m.group(1)), minutes);
    }

    String acknowledgement() {
        if (profile!=null) {
            var p=profile.split("\\|",-1);
            return "Mình sẽ nhớ trong 30 ngày cho kế hoạch mới, "+sessions+" buổi/tuần, "+minutes+
                " phút/buổi, "+("tang co".equals(p[0])?"tăng cơ":"giảm cân")+", "+p[1]+
                (p[2].startsWith("tai nha")?", tại nhà không dụng cụ":", phòng gym")+
                (food(p[3]).isEmpty()?"":", "+food(p[3]))+". Nói “quên sở thích tập” để xóa.";
        }
        return equals(FORGET)
                ? "Mình đã xóa tùy chọn tập đã ghi nhớ. Lịch đang có và tin nhắn cũ vẫn giữ nguyên."
                : "Mình sẽ nhớ " + sessions + " buổi/tuần, " + minutes
                + " phút/buổi cho lịch tập mới trong 30 ngày. Bạn có thể nói “quên sở thích tập” bất cứ lúc nào.";
    }

    void commit(JdbcTemplate db, AiWorkflowDraftService drafts, UUID actor, UUID conversation, UUID turn) {
        db.queryForObject("SELECT id FROM fitness.users WHERE id=? FOR UPDATE", UUID.class, actor);
        db.update("""
                DELETE FROM fitness.ai_conversation_contexts
                WHERE actor_id=? AND subject_id=? AND context_type='PLAN_SOURCE' AND source_schema_version=?
                """,actor,actor,SCHEMA);
        if (!equals(FORGET)) drafts.recordConversationContext(actor,
                new AiWorkflowDraftModels.RecordConversationContextCommand(conversation,turn,
                        AiWorkflowDraftModels.ConversationContextType.PLAN_SOURCE,null,null,null,null,SCHEMA,
                        profile==null ? Map.of("sessions",sessions,"minutes",minutes) :
                        Map.of("sessions",sessions,"minutes",minutes,"profile19",profile)));
    }

    static PlanPreferenceMemory load(JdbcTemplate db, UUID actor, UUID period, Instant now) {
        return db.query("""
                SELECT p.context_json->>'sessions', p.context_json->>'minutes', p.context_json->>'profile19'
                FROM fitness.ai_conversation_contexts p
                JOIN fitness.ai_conversations c ON p.conversation_id=c.id AND c.owner_user_id=p.actor_id
                JOIN fitness.ai_conversation_turns t ON t.id=p.turn_id AND t.conversation_id=c.id
                WHERE p.actor_id=? AND p.subject_id=? AND p.coaching_period_id IS NOT DISTINCT FROM ?
                  AND c.subject_id=p.subject_id AND c.actor_role='STUDENT' AND c.status='ACTIVE'
                  AND p.context_type='PLAN_SOURCE' AND p.source_schema_version=?
                  AND p.created_at>? AND t.status='SUCCEEDED' AND t.result_type='INFORMATION'
                ORDER BY p.created_at DESC LIMIT 1
                """, (rs,n)->new PlanPreferenceMemory(rs.getInt(1),rs.getInt(2),enabled19()?rs.getString(3):null),actor,actor,period,SCHEMA,
                Timestamp.from(now.minusSeconds(30L*86400))).stream().filter(p ->
                        p.sessions>=1 && p.sessions<=7 && p.minutes>=15 && p.minutes<=180).findFirst().orElse(null);
    }

    Map<String,Object> supply(Map<String,Object> explicit) {
        var result=new LinkedHashMap<>(explicit);
        if (!explicit.containsKey("unavailableWeekdays") && !explicit.containsKey("preferredWeekdays"))
            result.putIfAbsent("preferredDaysPerWeek",sessions);
        result.putIfAbsent("preferredSessionMinutes",minutes);
        return result;
    }
}
