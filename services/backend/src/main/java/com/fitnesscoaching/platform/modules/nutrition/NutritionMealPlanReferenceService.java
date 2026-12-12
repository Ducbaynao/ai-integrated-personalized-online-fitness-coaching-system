package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class NutritionMealPlanReferenceService implements NutritionMealPlanReferencePort {

    private static final TypeReference<List<Map<String, Object>>> LIST_OF_MAPS = new TypeReference<>() {};
    private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};

    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public NutritionMealPlanReferenceService(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public MealPlanReferenceDetail saveReference(SaveMealPlanReferenceCommand cmd) {
        if (cmd == null || cmd.ownerId() == null || cmd.confirmedByActorId() == null) {
            throw new IllegalArgumentException("ownerId and confirmedByActorId are required.");
        }
        if (!cmd.ownerId().equals(cmd.confirmedByActorId())) {
            throw new IllegalArgumentException("Only the owning Student may confirm saving a meal plan reference.");
        }
        if (cmd.commandKey() == null || cmd.commandKey().isBlank()) {
            throw new IllegalArgumentException("commandKey is required.");
        }
        if (cmd.startDate() == null || cmd.endExclusive() == null || !cmd.endExclusive().isAfter(cmd.startDate())) {
            throw new IllegalArgumentException("Invalid date range for meal plan reference.");
        }
        if (!"VALIDATED".equals(cmd.validationStatus()) && !"UNVERIFIED".equals(cmd.validationStatus())) {
            throw new IllegalArgumentException("Unsupported validationStatus for saving: " + cmd.validationStatus());
        }
        if ("UNVERIFIED".equals(cmd.validationStatus()) && cmd.fullyValidated()) {
            throw new IllegalArgumentException("UNVERIFIED reference meal plan cannot have fullyValidated=true.");
        }

        // Idempotent lookup by (owner_id, command_key)
        List<MealPlanReferenceDetail> existing = jdbcTemplate.query("""
                SELECT id, owner_id, confirmed_by_actor_id, title, start_date, end_exclusive, timezone,
                       totals_complete, validation_status, fully_validated, unverified_checks_json,
                       findings_json, target_references_json, provenance_json, days_json,
                       source_draft_id, source_draft_revision, version, created_at, updated_at
                FROM fitness.nutrition_meal_plans
                WHERE owner_id = ? AND command_key = ?
                """, (rs, rowNum) -> mapDetail(rs), cmd.ownerId(), cmd.commandKey());
        if (!existing.isEmpty()) {
            return existing.get(0);
        }

        UUID id = UUID.randomUUID();
        Instant now = Instant.now();
        String title = (cmd.title() == null || cmd.title().isBlank())
                ? "Thực đơn tham khảo (" + cmd.startDate() + ")"
                : cmd.title().trim();
        if (title.length() > 160) {
            title = title.substring(0, 160);
        }
        String timezone = (cmd.timezone() == null || cmd.timezone().isBlank()) ? "UTC" : cmd.timezone().trim();

        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_meal_plans (
                    id, owner_id, confirmed_by_actor_id, title, start_date, end_exclusive, timezone,
                    totals_complete, validation_status, fully_validated,
                    unverified_checks_json, findings_json, target_references_json, provenance_json, days_json,
                    source_draft_id, source_draft_revision, command_key, version, created_at, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?,
                    CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb),
                    ?, ?, ?, 1, ?, ?
                )
                """,
                id,
                cmd.ownerId(),
                cmd.confirmedByActorId(),
                title,
                Date.valueOf(cmd.startDate()),
                Date.valueOf(cmd.endExclusive()),
                timezone,
                cmd.totalsComplete(),
                cmd.validationStatus(),
                cmd.fullyValidated(),
                toJson(cmd.unverifiedChecks() != null ? cmd.unverifiedChecks() : List.of()),
                toJson(cmd.findings() != null ? cmd.findings() : List.of()),
                toJson(cmd.targetReferences() != null ? cmd.targetReferences() : Map.of()),
                toJson(cmd.provenance() != null ? cmd.provenance() : Map.of()),
                toJson(cmd.days() != null ? cmd.days() : Map.of()),
                cmd.sourceDraftId(),
                cmd.sourceDraftRevision(),
                cmd.commandKey(),
                Timestamp.from(now),
                Timestamp.from(now));

        return findOwnedReference(cmd.ownerId(), id)
                .orElseThrow(() -> new IllegalStateException("Inserted meal plan reference could not be reloaded."));
    }

    @Override
    @Transactional(readOnly = true)
    public List<MealPlanReferenceSummary> listOwnedReferences(UUID actorId) {
        if (actorId == null) {
            return List.of();
        }
        return jdbcTemplate.query("""
                SELECT id, title, start_date, end_exclusive, timezone, totals_complete,
                       validation_status, fully_validated,
                       jsonb_array_length(unverified_checks_json) AS unverified_count,
                       jsonb_array_length(findings_json) AS findings_count,
                       source_draft_id, source_draft_revision, version, created_at
                FROM fitness.nutrition_meal_plans
                WHERE owner_id = ?
                ORDER BY created_at DESC, id DESC
                """, (rs, rowNum) -> new MealPlanReferenceSummary(
                UUID.fromString(rs.getString("id")),
                rs.getString("title"),
                rs.getDate("start_date").toLocalDate(),
                rs.getDate("end_exclusive").toLocalDate(),
                rs.getString("timezone"),
                rs.getBoolean("totals_complete"),
                rs.getString("validation_status"),
                rs.getBoolean("fully_validated"),
                rs.getInt("unverified_count"),
                rs.getInt("findings_count"),
                UUID.fromString(rs.getString("source_draft_id")),
                rs.getInt("source_draft_revision"),
                rs.getLong("version"),
                rs.getTimestamp("created_at").toInstant()
        ), actorId);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<MealPlanReferenceDetail> findOwnedReference(UUID actorId, UUID planId) {
        if (actorId == null || planId == null) {
            return Optional.empty();
        }
        List<MealPlanReferenceDetail> rows = jdbcTemplate.query("""
                SELECT id, owner_id, confirmed_by_actor_id, title, start_date, end_exclusive, timezone,
                       totals_complete, validation_status, fully_validated, unverified_checks_json,
                       findings_json, target_references_json, provenance_json, days_json,
                       source_draft_id, source_draft_revision, version, created_at, updated_at
                FROM fitness.nutrition_meal_plans
                WHERE id = ? AND owner_id = ?
                """, (rs, rowNum) -> mapDetail(rs), planId, actorId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    private MealPlanReferenceDetail mapDetail(ResultSet rs) throws SQLException {
        return new MealPlanReferenceDetail(
                UUID.fromString(rs.getString("id")),
                UUID.fromString(rs.getString("owner_id")),
                UUID.fromString(rs.getString("confirmed_by_actor_id")),
                rs.getString("title"),
                rs.getDate("start_date").toLocalDate(),
                rs.getDate("end_exclusive").toLocalDate(),
                rs.getString("timezone"),
                rs.getBoolean("totals_complete"),
                rs.getString("validation_status"),
                rs.getBoolean("fully_validated"),
                readListOfMaps(rs.getString("unverified_checks_json")),
                readListOfMaps(rs.getString("findings_json")),
                readMap(rs.getString("target_references_json")),
                readMap(rs.getString("provenance_json")),
                MealTimeSuggestions.forRead(readMap(rs.getString("days_json"))),
                UUID.fromString(rs.getString("source_draft_id")),
                rs.getInt("source_draft_revision"),
                rs.getLong("version"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant()
        );
    }

    private String toJson(Object value) {
        return objectMapper.writeValueAsString(value);
    }

    private List<Map<String, Object>> readListOfMaps(String json) {
        if (json == null || json.isBlank()) {
            return Collections.emptyList();
        }
        return objectMapper.readValue(json, LIST_OF_MAPS);
    }

    private Map<String, Object> readMap(String json) {
        if (json == null || json.isBlank()) {
            return Collections.emptyMap();
        }
        return objectMapper.readValue(json, MAP_TYPE);
    }
}
