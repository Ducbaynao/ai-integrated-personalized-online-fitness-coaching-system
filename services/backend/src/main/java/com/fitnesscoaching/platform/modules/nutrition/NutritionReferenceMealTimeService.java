package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.common.concurrency.SubjectSourceLock;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.MealPlanReferenceDetail;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Explicit owner edits to reference meal times. Never applies a calendar or modifies nutrition facts. */
@Service
public class NutritionReferenceMealTimeService {
    public record Change(String date, String mealId, String time) {}
    public record Edit(long expectedVersion, String commandKey, List<Change> changes) {}
    private final com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort planner;
    private final JdbcTemplate db;
    private final ObjectMapper mapper;
    private final NutritionMealPlanReferencePort references;

    public NutritionReferenceMealTimeService(JdbcTemplate db, ObjectMapper mapper, NutritionMealPlanReferencePort references,
            com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort planner) {
        this.planner = planner;
        this.db = db; this.mapper = mapper; this.references = references;
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public MealPlanReferenceDetail edit(UUID actor, UUID id, Edit input) {
        require(input != null && input.commandKey() != null && !input.commandKey().isBlank()
                && input.commandKey().length() <= 120 && input.expectedVersion() > 0
                && input.changes() != null && !input.changes().isEmpty() && input.changes().size() <= 900, "Dữ liệu giờ ăn không hợp lệ.");
        var accounts = db.queryForList("SELECT status::text FROM fitness.users WHERE id=? FOR SHARE", String.class, actor);
        if (!accounts.contains("ACTIVE")) throw failure(HttpStatus.FORBIDDEN, "Tài khoản không còn quyền chỉnh sửa.");
        if (db.queryForList("SELECT user_id FROM fitness.student_profiles WHERE user_id=? FOR NO KEY UPDATE", UUID.class, actor).isEmpty())
            throw failure(HttpStatus.FORBIDDEN, "Chỉ chủ thực đơn được chỉnh giờ.");
        SubjectSourceLock.lockStudentSources(db, actor);
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", "monthly-planner:" + actor);
        var plan = references.findOwnedReference(actor, id).orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án."));
        String hash;
        try { hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(mapper.writeValueAsString(List.of(id, input)).getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
        var receipts = db.queryForList("SELECT payload_hash FROM fitness.nutrition_reference_time_commands WHERE owner_id=? AND command_key=?", String.class, actor, input.commandKey());
        if (!receipts.isEmpty()) {
            if (!receipts.getFirst().equals(hash)) throw failure(HttpStatus.CONFLICT, "Mã thao tác đã được dùng cho nội dung khác.");
            return plan; // latest authoritative reference, no repeated mutation even after later edits
        }
        if (planner.findOwnedTemplate(actor, id).isPresent())
            throw failure(HttpStatus.CONFLICT, "Giáo án đã được chỉnh sửa trong kho. Hãy tải lại.");
        if (plan.version() != input.expectedVersion()) throw failure(HttpStatus.CONFLICT, "Giáo án đã thay đổi. Hãy tải lại trước khi lưu giờ.");
        Map<String, Object> days = new LinkedHashMap<>(plan.days());
        List<Change> before = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Change change : input.changes()) {
            require(change != null && change.date() != null && change.mealId() != null && change.time() != null
                    && (change.time().isEmpty() || change.time().matches("([01]\\d|2[0-3]):[0-5]\\d")), "Giờ ăn cần có dạng HH:mm hoặc để trống.");
            require(seen.add(change.date() + ":" + change.mealId()), "Bữa ăn bị trùng trong thao tác.");
            require(days.get(change.date()) instanceof Map<?, ?>, "Ngày không thuộc giáo án.");
            Map<String, Object> day = new LinkedHashMap<>((Map<String, Object>) days.get(change.date()));
            var meals = new ArrayList<>((List<Map<String, Object>>) day.getOrDefault("meals", List.of()));
            int matched = -1;
            for (int i = 0; i < meals.size(); i++) {
                String mealId = meals.get(i).get("mealId") instanceof String s && !s.isBlank() ? s : "meal-" + i;
                if (change.mealId().equals(mealId)) { require(matched == -1, "Định danh bữa ăn không duy nhất."); matched = i; }
            }
            require(matched >= 0, "Bữa ăn không thuộc ngày đã chọn.");
            Map<String, Object> meal = new LinkedHashMap<>(meals.get(matched));
            before.add(new Change(change.date(), change.mealId(), meal.get("time") instanceof String s ? s : ""));
            meal.put("mealId", change.mealId());
            meal.remove("suggestedTime");
            meal.put("timeStatus", change.time().isEmpty() ? "SUGGESTED" : "EDITED");
            if (change.time().isEmpty()) meal.remove("time"); else meal.put("time", change.time());
            meals.set(matched, meal); day.put("meals", meals); days.put(change.date(), day);
        }
        int changed = db.update("UPDATE fitness.nutrition_meal_plans SET days_json=?::jsonb, version=version+1, updated_at=clock_timestamp() WHERE id=? AND owner_id=? AND version=?",
                mapper.writeValueAsString(days), id, actor, input.expectedVersion());
        if (changed != 1) throw failure(HttpStatus.CONFLICT, "Giáo án đã thay đổi.");
        db.update("INSERT INTO fitness.nutrition_reference_time_commands(owner_id,command_key,plan_id,payload_hash,expected_version,resulting_version,before_times,after_times) VALUES (?,?,?,?,?,?,?::jsonb,?::jsonb)",
                actor, input.commandKey(), id, hash, input.expectedVersion(), input.expectedVersion() + 1, mapper.writeValueAsString(before), mapper.writeValueAsString(input.changes()));
        return references.findOwnedReference(actor, id).orElseThrow();
    }

    private static void require(boolean condition, String message) { if (!condition) throw failure(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException failure(HttpStatus status, String message) { return new ResponseStatusException(status, message); }
}
