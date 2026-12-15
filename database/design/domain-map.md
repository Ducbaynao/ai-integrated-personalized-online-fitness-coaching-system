# Database Domain Map

This map groups the physical PostgreSQL schema by business boundary. It is a navigation aid for developers and coding agents; Flyway migrations in `services/backend/src/main/resources/db/migration` remain the executable schema history.

## Authority rules

- PostgreSQL is the system of record for normalized business state.
- Spring Boot application services enforce business authority and lifecycle transitions.
- Student owns personal Fitness Goals and Nutrition Goals.
- An eligible Trainer controls Workout Plans only within authorized `HUMAN_COACH` scope.
- AI tables store runs, evidence, recommendations, and evaluation; they do not grant business authority.
- Admin tables support Platform Authority, least privilege, audited support, and governance. They do not grant Coaching Authority.
- Historical, versioned, applied, audit, and evidence records are not overwritten to make current state appear simpler.

## Domain ownership

| Domain | Main physical tables | Business authority and notes | Primary migrations |
| --- | --- | --- | --- |
| Identity and access | `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `auth_identities`, `refresh_tokens`, `one_time_tokens`, `user_devices`, `user_settings`, `session_revocation_events` | User identity plus platform security policy. Profile existence is not coaching authority. Tokens are stored as hashes where applicable. | V2, V16 |
| Account security and lifecycle | `user_account_status_history`, `mfa_factors`, `step_up_authentications`, `security_events` | Platform-authorized lifecycle and security evidence. Sensitive Admin actions may require step-up authentication. | V14 |
| Student profile | `student_profiles`, `student_availability_windows`, `student_movement_limitations`, `student_equipment`, `student_exercise_preferences` | Student-managed facts and preferences; health-adjacent data requires scoped access. Coaching Mode is not stored here. | V2, V3 |
| Trainer profile and eligibility | `trainer_profiles`, `trainer_certificates`, `trainer_specialties`, `trainer_specialty_assignments`, `trainer_applications`, `trainer_application_certificates`, `trainer_verification_documents`, `trainer_application_status_history`, `trainer_activity_status_history` | Platform verifies/activates capability. Profile creation or role assignment alone does not permit coaching. | V2, V10, V14, V18 |
| Measurement catalog | `measurement_units`, `metric_definitions`, `measurement_methods`, `measurement_sources`, `metric_supported_methods`, `measurement_source_priorities` | Platform-governed catalog used by all measurement sources; definitions do not contain observations. | V3, V16 |
| Exercise catalog | `exercise_categories`, `muscle_groups`, `equipment`, `exercise_movement_patterns`, `exercises`, `exercise_variations`, `exercise_muscles`, `exercise_equipment`, `exercise_media`, `exercise_tags`, `exercise_tag_assignments`, `exercise_guidance`, `exercise_canonical_mappings`, `exercise_merge_events` | Platform-governed content with `DRAFT`/`ACTIVE`/`ARCHIVED` lifecycle and optimistic versioning. Movement patterns use a governed nullable reference catalog; inactive values remain valid for history but are not selectable for new draft mutations. Referenced exercises are archived or canonically mapped, not destructively deleted. | V3, V15, V16, V22, V23 |
| Food and nutrient catalog | `food_categories`, `nutrients`, `foods`, `food_nutrients` | Platform-governed deterministic nutrition reference data. AI estimates do not replace confirmed food identity and quantity. | V3 |
| Coaching relationship | `coaching_relationships`, `coaching_relationship_status_history`, `coaching_resume_requests`, `coaching_command_receipts`, `coaching_periods`, `data_sharing_permissions` | Student-Trainer relationship and time-bounded decision authority. V24-V26 provide versioned bilateral lifecycle, immutable period identity, and scheduled-end semantics. V27 adds Student-owned scoped sharing with ordered `VIEW`/`CONTRIBUTE`/`MANAGE` levels, explicit history windows, non-overlap, optimistic versions, and append/close history. Relationship or period existence alone grants no Student-data authority. | V4, V12, V16, V24-V27 |
| Fitness Goal | `goal_types`, `fitness_goals`, `fitness_goal_status_history`, `fitness_goal_versions`, `goal_objectives`, `goal_targets`, `goal_proposals`, `goal_proposal_objectives`, `goal_proposal_targets`, `goal_transitions`, `goal_coaching_periods`, `goal_type_metric_requirements` | Student owns the Goal. Trainer/AI changes use a Proposal and Student confirmation. Versions and transitions preserve history. | V4, V16 |
| Workout templates and plans | `workout_templates`, `workout_template_versions`, `workout_template_sessions`, `workout_template_session_exercises`, `workout_plans`, `workout_plan_versions`, `workout_plan_sessions`, `workout_plan_session_exercises`, `workout_plan_status_history`, `workout_plan_command_receipts`, `workout_session_adjustments` | V28 makes decision ownership and successor lineage explicit, permits at most one ACTIVE plan per Student, applies aggregate CAS, preserves immutable published versions, and records lifecycle/idempotency evidence. Student controls self-directed successors; eligible Trainer controls Trainer-owned plans only through Coaching authority. | V5, V13, V16, V28 |
| Workout execution | `planned_workouts`, `workout_session_logs`, `exercise_logs`, `set_logs` | Planned intent and actual execution remain separate. V28 gives each materialized occurrence optimistic versioning and immutable plan-session source identity; publication never remaps an existing occurrence. | V5, V28 |
| Schedule | `trainer_availability_rules`, `trainer_availability_exceptions`, `recurring_schedules`, `appointments`, `reschedule_requests`, `appointment_history` | Student and Trainer collaborate within authorization. Appointment lifecycle does not implicitly mutate Workout lifecycle. | V5 |
| Planned Workout schedule proposals | `workout_schedule_proposals`, `workout_schedule_proposal_items`, `workout_schedule_proposal_history`; shared `workout_schedule_command_receipts` and confirmed `workout_schedule_batches` | Schedule owns Trainer proposal lifecycle and Student decision. ACCEPT invokes the Workout-owned materializer in one transaction; proposal creation and REJECT never write occurrences. The receipt key is actor-scoped across direct and proposal commands. | V31, V32 |
| Media | `media_files` | PostgreSQL stores ownership, object key, type, size, visibility, and lifecycle metadata; bytes remain in object storage. | V6 |
| Measurement observations | `integration_providers`, `integration_connections`, `ingestion_batches`, `raw_ingestion_records`, `measurement_batches`, `measurements`, `measurement_validation_events`, `measurement_checkins`, `measurement_checkin_requirements`, `measurement_checkin_batches`, `measurement_deduplication_groups`, `measurement_deduplication_members`, `measurement_conflict_resolutions` | Student/system observations retain source, method, provenance, quality, validation, and conflict evidence. Missing values are unknown, never zero. | V6, V16 |
| Progress and continuity | `progress_photos`, `training_activity_periods`, `return_to_training_assessments`, `progress_snapshots`, `progress_metric_values`, `goal_progress_checkpoints`, `goal_checkpoint_values`, `daily_training_aggregates`, `adherence_snapshots` | The photo table is retained only for legacy data and erasure checks since v5.17. Deterministic Progress Engine outputs precede AI context. Derived records retain calculation version, evidence, and source window. | V6 |
| Nutrition goals and targets | `nutrition_goal_types`, `nutrition_goals`, `nutrition_goal_status_history`, `nutrition_goal_versions`, `nutrition_proposals`, `nutrition_proposal_targets`, `daily_nutrition_targets`, `daily_nutrition_target_overrides`, `nutrition_override_history`, `nutrition_day_type_choices`, `nutrition_day_type_history`, `nutrition_target_day_snapshots`, `resolved_daily_nutrition_targets`, `nutrition_command_receipts`, `nutrition_review_requests` | Student owns strategic objectives. Trainer changes use Proposals and Student approval. V40 distinguishes legacy date semantics from new half-open versions, freezes daily target provenance separately from actual intake, and keeps one-day overrides version-bound. | V7, V13, V16, V39, V40 |
| Nutrition actuals | `meals`, `food_log_items`, `food_log_item_nutrients`, `daily_nutrition_summaries`, `daily_nutrition_log_status`, `food_analysis_requests`, `food_analysis_candidates` | Actual intake is separate from targets. No log, partial log, estimated food, and confirmed food remain distinguishable. | V7, V13 |
| Coaching review and attention | `attention_signals`, `coaching_review_schedules`, `coaching_reviews` | Deterministic rule signals are traceable to evidence and remain distinct from AI Recommendations. Trainer workflows use management by exception. | V8, V13 |
| Chat | `conversations`, `conversation_members`, `messages`, `message_attachments`, `message_read_receipts`, `chat_command_receipts` | V43 pins first-slice direct text conversation to immutable Coaching Period identity; one per period, actor-scoped send replay. Student reads own old periods; Trainer requires current period authority, irrespective of historical membership. | V8, V43 |
| Notification and events | `notification_preferences`, `notifications`, `notification_deliveries`, `outbox_events`, `push_devices`, `push_delivery_attempts` | V43 stores generic in-app chat notice and period identity in the same transaction as its message. Former Trainer cannot read old-period notices. V49 candidate adds explicit opt-in push devices and per-device due-time/claim-lease/provider states; no provider receipt proves device delivery. No retention policy is implemented. | V8, V43, V49 candidate |
| AI models and runs | `ai_models`, `ai_model_versions`, `prompt_templates`, `prompt_versions`, `ai_runs`, `ai_context_snapshots`, `ai_run_input_references`, `ai_run_knowledge_chunks`, `ai_validation_results`, `ai_recommendations`, `ai_recommendation_applications`, `ai_feedback`, `ai_threads`, `ai_thread_messages` | AI Assistance only. Spring validates structured output; authorized humans decide applicable changes. Replay/evaluation never changes Student business state. | V9 |
| Knowledge and RAG | `knowledge_documents`, `knowledge_versions`, `knowledge_chunks`, `knowledge_embeddings`, `knowledge_version_reviews`, `knowledge_processing_runs` | Admin-governed, versioned knowledge. Retrieval uses only eligible active versions. | V9, V15 |
| AI evaluation governance | `ai_evaluation_datasets`, `ai_evaluation_cases`, `ai_evaluation_runs`, `ai_evaluation_results`, `ai_replay_requests`, `ai_evaluation_comparisons` | Offline/system evaluation and replay evidence. No direct business application. | V15 |
| Admin governance | `user_reports`, `user_report_attachments`, `admin_actions`, `admin_action_policies`, `system_configurations`, `feature_flags`, `feature_flag_rollouts` | Permission-, scope-, and purpose-based Platform Authority with validation and audit. | V10, V14, V16 |
| Moderation and support | `moderation_cases`, `moderation_actions`, `support_cases`, `support_case_events`, `privileged_data_access_requests`, `privileged_data_access_events`, `data_correction_actions` | Support workflows cannot bypass domain validation. Sensitive access is reasoned, scoped, time-bound, and audited. | V14 |
| Audit, jobs, and integrations | `audit_logs`, `background_jobs`, `job_executions`, `integration_status_events` | Audit is immutable from Admin UI. Jobs expose controlled status/retry behavior without becoming business authority. | V10, V14 |
| Commercial | `trainer_packages`, `trainer_package_versions`, `subscriptions`, `payments`, `payment_transactions`, `invoices`, `invoice_items`, `trainer_reviews` | Later-phase commercial boundary built on identity, coaching relationship, versioning, and audit. | V10 |
| Data deletion | `data_deletion_requests`; local candidate `account_erasure_requests`, `account_erasure_holds`, `account_erasure_objects`, `account_erasure_events`, `account_erasure_audit_redactions`, `account_erasure_push_diagnostics` | V10 remains generic. V50 adds a default-off Account-owned workflow; Chat/Notification/Audit effects use owner ports. `DOMAIN_REVIEW_PENDING` is not complete active-data erasure. Hold authority and backup/provider proof remain open gates. | V10; V50 candidate |
| Organizations | `organizations`, `organization_locations`, `organization_memberships` | Later-phase organization boundary; membership does not override Student/Trainer authority rules. | V11 |
| Computer vision | `pose_analysis_sessions`, `pose_rep_events`, `movement_feedback`, `pose_keypoint_artifacts` | Phase 4 assistance with explicit safety limits. It does not replace qualified supervision or become the source of workout truth. | V11 |

## Migration index

| Migration | Purpose |
| --- | --- |
| `V1__foundation.sql` | Schema, extensions, enums, and reusable domains |
| `V2__identity_and_profiles.sql` | Identity, access, sessions, settings, Student and Trainer profiles |
| `V3__fitness_catalogs.sql` | Measurement, exercise, equipment, and food catalogs |
| `V4__coaching_and_goals.sql` | Coaching authority, permissions, Fitness Goals, versions, proposals, and transitions |
| `V5__workouts_and_schedule.sql` | Templates, plans, execution logs, availability, appointments, and changes |
| `V6__measurements_and_progress.sql` | Media, ingestion, Measurements, continuity, and Progress Engine storage |
| `V7__nutrition.sql` | Nutrition goals, targets, food logs, analysis candidates, and summaries |
| `V8__communication_and_notifications.sql` | Chat, notification, Attention Signals, and outbox |
| `V9__ai_and_knowledge.sql` | AI runs/recommendations and versioned RAG knowledge |
| `V10__admin_commercial_and_audit.sql` | Trainer verification, platform governance, commercial records, audit, and deletion |
| `V11__organizations_and_computer_vision.sql` | Organization and future movement-analysis boundaries |
| `V12__integrity_indexes_and_views.sql` | Cross-domain integrity, indexes, and operational views |
| `V13__nutrition_schedule_and_coaching_review.sql` | Missing nutrition lifecycle, plan adjustments, and coaching review |
| `V14__admin_governance_and_security.sql` | Admin permission workflows, moderation/support, jobs, MFA, and security events |
| `V15__content_and_ai_governance.sql` | Content merge/version review and AI evaluation/replay governance |
| `V16__domain_completeness_and_invariants.sql` | Remaining catalogs, check-ins, deduplication, policies, and session revocation |
| `V17__seed_initial_roles.sql` | Seed initial system roles (STUDENT, TRAINER, ADMIN) |
| `V18__trainer_application_submission_schema.sql` | Trainer verification state alignment, applicant note, certificates junction, and unique pending application constraint |
| `V23__exercise_movement_pattern_catalog.sql` | Governed Exercise movement-pattern vocabulary and referential integrity |
| `V28__workout_plan_domain_persistence.sql` | Workout Plan ownership, lifecycle/CAS/history, successor lineage, idempotent receipts, immutable occurrence source, and one-ACTIVE-plan uniqueness |
| `V32__workout_schedule_proposals.sql` | Pending Trainer schedule proposals/items, optimistic status history, actor-scoped proposal receipts, and confirmed-batch proposal lineage |

## Change rules

1. Never edit an applied migration; add the next ordered migration after the latest executable migration.
2. A table belongs to one owning module even when other modules read its published contract.
3. Modules do not access another module's repository directly.
4. Cross-module changes use application services, commands, or committed domain events.
5. New physical tables or important ownership changes must update this map and `docs/04-database/data-model.md`.
6. Do not add a permanent Coaching Mode field to `student_profiles`, collapse Goal/Plan/Target history, merge Appointment with Workout, or encode missing observations as zero.

### Private chat media and shared snapshots

Chat owns `chat_message_contents` and `chat_content_audience`. A committed snapshot belongs to one message and contains only the selected projection of the sender's source. Revocation removes its payload and retains the message. Media reuse private `media_files` and `message_attachments`. A durable `chat_upload_cleanup` reservation covers the interval between object upload and message commit. The worker reconciles abandoned reservations. Account erasure conceals the payload and uses the existing chat binary erasure path.


## V92 — planner selections from accepted nutrition references

`monthly_planner_selections` remains Workout/Planner-owned selection history. Exactly one FK source is required: existing `template_id` or new `nutrition_plan_id` to Nutrition-owned `nutrition_meal_plans`. The latter FK is deferred for the existing account-erasure transaction ordering. No library source copy or migration of reference rows is made. Applied calendar content remains immutable `monthly_planner_revisions` JSON, with original nutrition snapshots/provenance under `nutritionDay`. `source_template_id` is null for nutrition revisions; `selection_id` resolves their actual source. No extra `planned_meals`, Food Log or target rows are written by this calendar-design command. One ACTIVE selection per student and command receipts remain enforced.

V92 alters two tables and adds one partial index; it preserves existing rows and constraints. `monthly_planner_revisions.replaced_workout_days` is nullable JSONB constrained to an array: null preserves legacy projection behavior, an empty array means meals-only Apply, and day strings identify replacement of the workout lane. This prevents meals-only Apply from hiding executable workout occurrences. It requires brief schema locks and forward application before starting the new Backend. Tested on PG18 Testcontainers and a disposable restore of dev backup; subsequently applied to dev with explicit owner approval on 12/12/2026. See `reports/planner-apply-runtime-20261212/execution-result.md` for runtime evidence and `handoff.md` for recovery.

## V93 — explicit reference meal-hour edits

Nutrition owns nutrition_reference_time_commands, an append-only-through-API time-edit audit/receipt keyed by owner and commandKey, with plan FK, payload hash, expected/resulting versions and before/after time metadata. Erasure cascades remove receipts with owner/source. No copied meal facts, food catalog rows, backfill or inferred hours. Existing nutrition_meal_plans.days_json stores official per-day meals[].time and stable mealId; its version increments atomically under the same source/planner fences as Apply. Other reference facts and applied calendar revisions are preserved. V93 creates one table and requires brief FK schema locks. Testcontainers and isolated restored V92 clone rehearsal passed; subsequently applied to dev with explicit owner approval on12/12/2026. Live source save and cross-month calendar readback PASS; Device UAT NOT RUN. Evidence: reports/planner-meal-times-20261212/execution-result.md.
