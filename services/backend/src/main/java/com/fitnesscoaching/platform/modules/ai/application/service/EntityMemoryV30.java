package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** Scoped, opaque turn references. Never expose media identifiers to the planner. */
final class EntityMemoryV30 {
    static boolean v32() { return Boolean.parseBoolean(System.getenv("AI_AGENT_V32_ENABLED")); }

    static boolean enabled() {return Boolean.parseBoolean(System.getenv("AI_AGENT_V30_ENABLED"));}

    static Map<String,String> images(JdbcTemplate db, UUID actor, UUID conversation, int index) {
        var hashes=new HashSet<String>();
        var records=new LinkedHashMap<String,String>();
        db.query("""
            SELECT t.turn_index, r.context_json->>'predictedLabel',r.media_sha256
            FROM fitness.ai_conversation_contexts r
            JOIN fitness.ai_conversation_turns t ON t.id=r.turn_id AND t.conversation_id=r.conversation_id
            JOIN fitness.media_files m ON m.id=r.media_id AND m.id=t.attached_media_id
            JOIN fitness.ai_conversations c ON c.id=t.conversation_id
            WHERE c.id=? AND c.owner_user_id=? AND c.subject_id=? AND c.actor_role='STUDENT'
              AND r.actor_id=c.owner_user_id AND r.subject_id=c.subject_id
              AND m.owner_user_id=c.owner_user_id AND m.deleted_at IS NULL AND m.scan_status='CLEAN'
              AND m.media_purpose='AI_EXERCISE_IMAGE' AND t.status='SUCCEEDED'
              AND r.context_type='EXERCISE_RECOGNITION' AND r.context_json->>'decision'='SUPPORTED'
              AND r.created_at>now()-interval '30 minutes' AND t.turn_index BETWEEN ? AND ?
            ORDER BY t.turn_index DESC LIMIT 5
            """,rs -> {
                String label=rs.getString(2);
                if (v32() && rs.getString(3)!=null && !hashes.add(rs.getString(3))) return;
                if (DialogueContextV7.safe(label) && label.matches("[\\p{L}0-9 ()-]{2,80}"))
                    records.put("T"+rs.getInt(1),label);
            },conversation,actor,actor,index-10,index-1);
        return records;
    }

    static Map<String,List<String>> titles(Object rawDays, String list, String field) {
        var result=new TreeMap<String,List<String>>();
        if (rawDays instanceof Map<?,?> days) {
            for (var row:days.entrySet()) {
                if (!(row.getValue() instanceof Map<?,?> day) || !(day.get(list) instanceof List<?> items)) continue;
                var names=new ArrayList<String>();
                for (Object item:items) {
                    if (item instanceof Map<?,?> values && values.get(field) instanceof String title
                            && title.length()<=80 && DialogueContextV7.safe(title)) names.add(title);
                    if (names.size()>=8) break;
                }
                if (!names.isEmpty()) result.put(row.getKey().toString(),names);
                if (result.size()>=14) break;
            }
        }
        return result;
    }

    static String name(String label) {
        if (label==null) return null;
        String folded=PlanAvailability.fold(label);
        if (v32()) {
            String alias = switch(folded.trim()) {
                case "squat","air squat","bodyweight squat","squat khong ta" -> "Air Squat";
                case "keo xo ngoi","keo xo","lat pulldown","cable lat pulldown","seated lat pulldown" -> "Cable Lat Pulldown";
                default -> null;
            };
            if (alias!=null) return alias;
        }
        for (String part:folded.replace(")","").split("\\(")) {
            if (Set.of("keo xa don","keo xa","pull-up","pull up","pull-ups","pull ups").contains(part.trim()))
                return "Pull Up";
            String alias=ExerciseEdit.canonical(part.trim());
            if (!alias.equals(part.trim())) return alias;
        }
        return label.matches("[\\p{L} -]{2,60}") ? label : null;
    }

    static String prefix(int revision) {return "Xác nhận ảnh (bản "+revision+") ";}
    static String question(int revision, String ref, String name, java.time.LocalDate date) {
        if (v32()) return "Bạn đồng ý thêm "+name+" vào ngày "+date+
                ("Pull Up".equals(name)?" ngoài thư viện, 1 hiệp 1 lần và xác nhận có xà đơn không?"
                :" theo biến thể trong thư viện, 1 hiệp không?");
        return prefix(revision)+ref+" • "+date+" • "+name+
            ("Pull Up".equals(name)?" ngoài thư viện, 1 hiệp 1 lần. Bạn có xà đơn và muốn thêm bài này không?"
                :" vào buổi tập. Bạn đồng ý thêm bài này không?");
    }
}
