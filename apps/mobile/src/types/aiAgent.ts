import { KnowledgeCitation } from '@/types/aiKnowledge';

export type AgentResultType =
  | 'INFORMATION'
  | 'CLARIFICATION_REQUIRED'
  | 'PROPOSAL_DRAFT'
  | 'INSUFFICIENT_DATA'
  | 'BLOCKED';

export interface AiConversationSummary {
  pinned?: boolean;
  conversationId: string;
  actorRole: 'STUDENT' | 'TRAINER' | 'ADMIN';
  subjectId: string | null;
  title: string;
  status: 'ACTIVE' | 'ARCHIVED';
  updatedAt: string;
}

export interface AiProposalDraft {
  proposalType: 'F03_WORKOUT_ADJUSTMENT' | 'F05_WORKOUT_RESCHEDULE';
  recommendationId: string | null;
  status: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface UploadedAiExerciseImage {
  mediaId: string;
  sha256: string;
  contentType: 'image/jpeg' | 'image/png';
  sizeBytes: number;
}

export interface WorkflowDraftSummary {
  draftId: string;
  draftType: WorkflowType;
  revision: number;
  status: WorkflowDraftStatus;
}

export interface RecognitionSummary {
  recognitionId: string;
  conversationId: string;
  turnId: string;
  mediaId: string;
  mediaSha256: string;
  decision: 'SUPPORTED' | 'ASK' | 'OUT_OF_SCOPE';
  predictedLabel: string | null;
  observedExercise: string | null;
  reasoningBrief: string | null;
  askReason: string | null;
  outOfScopeDetail: string | null;
  resultSource: 'PROVIDER' | 'SIMULATED' | 'CACHE';
  originContextId: string | null;
  modelVersion: string;
  promptVersion: string;
  schemaVersion: string;
  catalogMapped: boolean;
  createdAt: string;
}

export type WorkflowType =
  | 'EXERCISE_IDENTIFY'
  | 'PLAN_DAY_PATCH'
  | 'PLAN_RANGE_CREATE'
  | 'INBODY_EXTRACT'
  | 'NUTRITION_MEAL_PLAN';

export type WorkflowDraftStatus =
  | 'NEEDS_INPUT'
  | 'DRAFT_READY'
  | 'SAVED_TO_LIBRARY'
  | 'INBODY_SAVED'
  | 'MEAL_PLAN_SAVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'FAILED';

export interface AgentTimeContext {
  serverNow: string;
  timezone: string;
  localToday: string;
  weekStartsOn: string;
  frozenAt: string;
}

export interface AgentResolvedPeriod {
  status: 'RESOLVED' | 'NEEDS_CLARIFICATION' | 'INVALID' | 'NO_DATE_EXPRESSION';
  startDate: string | null;
  endExclusive: string | null;
  inclusiveEndDate: string | null;
  totalDays: number;
  rawExpression: string | null;
  resolutionRule: string | null;
  clarificationReason: string | null;
  clarificationOptions: Record<string, unknown>[];
}

export interface ExerciseReference {
  source: 'CATALOG' | 'CUSTOM';
  catalogExerciseId: string | null;
  catalogVariationId: string | null;
  displayName: string;
  variantLabel: string | null;
  matchMethod: string | null;
  confirmationState: string | null;
  sourceMediaId: string | null;
  recognitionTurnId: string | null;
  recognitionId: string | null;
}

export interface PlanExerciseItem {
  id: string;
  catalogVariationId?: string | null;
  name: string;
  variantLabel?: string | null;
  sets: string;
  kind: 'reps' | 'seconds' | string;
  count: string;
  load: string;
  loadUnit?: string | null;
  loadGuidance?: string | null;
  restSeconds?: number | null;
  time: string;
  notes?: string;
  source: 'CATALOG' | 'CUSTOM' | string;
  itemId: string;
  order: number;
  sessionId?: string | null;
  parameterSources?: Record<string, string>;
}

export interface PlanMealItem {
  name: string;
  food: string;
  time: string;
  kcal: string;
  itemId: string;
  order: number;
}

export interface PlanDaySnapshot {
  title: string;
  workoutTime: string;
  exercises: PlanExerciseItem[];
  meals: PlanMealItem[];
}

export interface PlanDayPatchDiff {
  targetDate: string;
  rangeStart?: string;
  rangeEndExclusive?: string;
  totalRangeDays?: number;
  action: 'ADDED' | 'NO_OP';
  noOpReason?: string | null;
  addedExercises: PlanExerciseItem[];
  preservedExercisesOnTargetDay: number;
  preservedMealsOnTargetDay: number;
  preservedOtherDaysCount: number;
  totalDaysInSnapshot: number;
  droppedLegacyDays?: number[];
  sourceVersion?: number | string | null;
  draftRevision?: number;
}

export interface ClarificationOption {
  optionId: string;
  source?: 'CATALOG' | 'CUSTOM' | 'RECOGNIZED';
  sourceKind?: 'TEMPLATE' | 'CURRENT_MONTH' | 'NEW_TEMPLATE';
  catalogExerciseId?: string | null;
  catalogVariationId?: string | null;
  displayName?: string;
  variantLabel?: string | null;
  exerciseName?: string | null;
  variationName?: string | null;
  reason?: string;
  editable?: boolean;
  sourceTemplateId?: string;
  sourceTemplateVersion?: number;
  templateName?: string;
  templateKind?: string;
  sourceMonth?: string;
  sourceMonthVersion?: number;
  startDate?: string;
  label?: string;
  suggestedLegacyAnchorMonth?: string;
  legacyAnchorMonth?: string;
  unmappableDaysAction?: string;
  expandRangeToIncludeTarget?: boolean;
  legacyDuplicateDecision?: string;
}

export interface WorkflowClarification {
  graphAction?: 'ASK_GOAL' | 'ASK_WORKOUT' | 'ASK_SCHEDULE' | 'ASK_ALLERGY' | 'RETRY';
  availableDays?: number | null;
  message?: string | null;
  reasonCode?: string | null;
  clarificationType?:
    | 'SELECT_EXERCISE_MATCH'
    | 'SELECT_SOURCE_TEMPLATE'
    | 'PROVIDE_MISSING_TIME'
    | 'SELECT_PERIOD'
    | 'PROVIDE_RANGE_PREFERENCES'
    | string;
  pendingReason?: string;
  question?: string;
  nextStep?: string;
  selectedOptionId?: string;
  validationLevel?: string;
  wf22ValidationPending?: boolean;
  validationStatus?: string;
  prompts?: {
    field: string;
    reasonCode: string;
    question: string;
  }[];
  fieldDefinitions?: Record<
    string,
    {
      type: string;
      min?: number;
      max?: number;
    }
  >;
  unmappableDays?: {
    dayNumber: number;
    title?: string;
    exerciseCount: number;
    mealCount: number;
  }[];
  options?: ClarificationOption[];
}

export interface PlanRangeExerciseItem {
  itemId?: string;
  sequenceNumber?: number;
  source: 'CATALOG' | 'CUSTOM' | string;
  catalogExerciseId?: string | null;
  catalogVariationId?: string | null;
  displayName: string;
  variationName?: string | null;
  sets?: number | null;
  kind?: 'REPS' | 'DURATION' | string;
  count?: number | null;
  restSeconds?: number | null;
  load?: string | null;
  time?: string | null;
  notes?: string | null;
}

export interface PlanRangeDay {
  explicitOneOffSkip?: boolean;
  date: string;
  isRestDay: boolean;
  focus?: string | null;
  estimatedDurationMinutes?: number | null;
  notes?: string | null;
  exercises: PlanRangeExerciseItem[];
}

export interface PlanRangeValidationFinding {
  ruleId: string;
  ruleVersion: string;
  severity: 'BLOCKING' | 'NEEDS_INPUT' | 'UNVERIFIED' | 'ERROR' | 'INFO' | string;
  reasonCode: string;
  date?: string | null;
  sessionSlot?: string | null;
  itemSequence?: number | null;
  sourceReference?: string | null;
  message: string;
  requiredAction?: string | null;
}

export interface PlanRangeValidationReport {
  validatorVersion: string;
  validationScope: string;
  medicalClearanceDisclaimer: string;
  status: 'PASSED' | 'NEEDS_INPUT' | 'BLOCKED' | 'ERROR' | string;
  passed: boolean;
  checkedChecks: string[];
  unverifiedChecks: string[];
  findings: PlanRangeValidationFinding[];
  validatedAt?: string;
}

export interface NutritionFoodPortionOption {
  label: string;
  gramsPerServing?: number | null;
  gramsPerMl?: number | null;
}

export interface NutritionFoodCandidateOption {
  catalogFoodId: string;
  fdcId?: number | null;
  name: string;
  portions?: NutritionFoodPortionOption[];
}

export interface NutritionMacroTotals {
  energyKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
}

export interface NutritionMealPlanItem {
  /** Display only. Never a verified nutrient or a food log. */
  aiKcalPer100g?: number | null;
  /** Retained name in earlier saved reference snapshots. */
  foodName?: string | null;
  itemId: string;
  sequenceNumber?: number;
  foodNameQuery?: string | null;
  catalogFoodId?: string | null;
  catalogFdcId?: number | null;
  catalogFoodName?: string | null;
  catalogRevisionNumber?: number | null;
  quantity: number | null;
  basis: 'GRAM' | 'SERVING' | 'MILLILITRE' | string;
  portionLabel?: string | null;
  availablePortions?: NutritionFoodPortionOption[];
  preparationState?: 'RAW' | 'COOKED' | 'UNSPECIFIED' | string;
  preparationStatus?: string | null;
  resolutionStatus?: string | null;
  missingNutrients?: string[];
  candidateOptions?: NutritionFoodCandidateOption[];
  computedGrams?: number | null;
  computedNutrients?: NutritionMacroTotals | null;
  allergenVerificationStatus?: string | null;
  allergenEvidence?: string | null;
  restrictionVerificationStatus?: string | null;
  restrictionEvidence?: string | null;
}

export interface NutritionMealPlanMeal {
  suggestedTime?: string;
  timeStatus?: 'EDITED' | 'CONFIRMED' | 'SUGGESTED';
  /** Stable within its source day. Legacy snapshots use meal-{original index}. */
  mealId?: string;
  /** An explicitly recorded schedule time; suggested slot defaults are not persisted. */
  time?: string;
  mealSlot: string;
  title?: string | null;
  totalsComplete: boolean;
  totals: NutritionMacroTotals | null;
  items: NutritionMealPlanItem[];
}

export interface NutritionNutrientComparison {
  nutrientCode: string;
  measuredTotal: number | null;
  measuredUnit?: string | null;
  targetPresent: boolean;
  targetAmount: number | null;
  targetUnit?: string | null;
  targetDayTypeUsed?: string | null;
  targetResolutionSource?: string | null;
  unitCompatible?: boolean | null;
  delta: number | null;
  targetMet: boolean | null;
  status: string;
}

export interface NutritionMealPlanTargetComparison {
  totalsComplete: boolean;
  targetEffectiveOnDate: boolean;
  targetVersionNumber?: number | null;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  llmDeclaredDayType?: string | null;
  effectiveDayType?: string | null;
  dayTypeSource?: string | null;
  dayTypeVerificationStatus?: string | null;
  scheduleContextVerified?: boolean;
  toleranceRuleStatus?: string | null;
  targetMet: boolean | null;
  overallStatus?: string | null;
  targetAmounts?: Record<string, number>;
  energyKcalDelta?: number | null;
  proteinGDelta?: number | null;
  carbohydrateGDelta?: number | null;
  fatGDelta?: number | null;
  nutrients?: Record<string, NutritionNutrientComparison>;
}

export interface NutritionMealPlanDay {
  explicitOneOffSkip?: boolean;
  findings?: NutritionMealPlanFinding[];
  date: string;
  dayType?: string | null;
  dayTypeSource?: string | null;
  dayTypeVerificationStatus?: string | null;
  totalsComplete: boolean;
  validationStatus?: string | null;
  fullyValidated?: boolean;
  totals: NutritionMacroTotals | null;
  targetComparison: NutritionMealPlanTargetComparison | null;
  meals: NutritionMealPlanMeal[];
  notes?: string | null;
}

export interface NutritionMealPlanFinding {
  severity: 'BLOCKER' | 'ACTION_REQUIRED' | 'UNVERIFIED' | 'WARNING' | string;
  category?: string;
  reasonCode: string;
  date?: string | null;
  mealSlot?: string | null;
  itemId?: string | null;
  message: string;
  requiresItemVerification?: boolean;
  genericUserConfirmationAllowed?: boolean;
}

export interface WorkflowDraftView {
  draftId: string;
  workflowType: WorkflowType;
  conversationId: string;
  actorId: string;
  actorRole: string;
  subjectId: string;
  coachingPeriodId: string | null;
  coachingMode: 'SELF_DIRECTED' | 'HUMAN_COACH' | string;
  revision: number;
  latestRevision: number;
  status: WorkflowDraftStatus;
  timeContext: AgentTimeContext | null;
  resolvedPeriod: AgentResolvedPeriod | null;
  sourceVersions: Record<string, unknown>;
  payload: Record<string, unknown>;
  explanation: string | null;
  missingData: string[];
  clarification: WorkflowClarification | null;
  warnings: string[];
  references: Record<string, unknown>;
  sourceTurnId: string | null;
  sourceAiRunId: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatchWorkflowDraftRequest {
  expectedRevision: number;
  commandKey: string;
  patchType?: string;
  changes: Record<string, unknown>;
}

export interface ClarifyWorkflowDraftRequest {
  expectedRevision: number;
  commandKey: string;
  clarificationType: string;
  selection: Record<string, unknown>;
}

export interface WorkflowCapabilitiesView {
  datedPlannerEnabled: boolean;
  planDayPatchSaveEnabled: boolean;
  planRangeCreateEnabled: boolean;
  rangeBatchTimeEnabled?: boolean;
  planRangeSaveEnabled?: boolean;
  inbodyExtractEnabled: boolean;
  inbodyConfirmSaveEnabled: boolean;
  nutritionMealPlanEnabled?: boolean;
  nutritionMealPlanSaveEnabled?: boolean;
  datedPlannerApplyEnabled: boolean;
  datedPlannerMaxDays: number;
}

export interface MealPlanReferenceSummary {
  id: string;
  title: string;
  startDate: string;
  endExclusive: string;
  timezone: string;
  totalsComplete: boolean;
  validationStatus: 'VALIDATED' | 'UNVERIFIED' | string;
  fullyValidated: boolean;
  unverifiedCount: number;
  findingsCount: number;
  sourceDraftId: string;
  sourceDraftRevision: number;
  version: number;
  createdAt: string;
}

export interface MealPlanReferenceDetail {
  id: string;
  ownerId: string;
  confirmedByActorId: string;
  title: string;
  startDate: string;
  endExclusive: string;
  timezone: string;
  totalsComplete: boolean;
  validationStatus: 'VALIDATED' | 'UNVERIFIED' | string;
  fullyValidated: boolean;
  unverifiedChecks: Record<string, unknown>[];
  findings: Record<string, unknown>[];
  targetReferences: Record<string, unknown>;
  provenance: Record<string, unknown>;
  days: Record<string, unknown>;
  sourceDraftId: string;
  sourceDraftRevision: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type InbodyExtractionStatus =
  | 'SUCCEEDED'
  | 'PARTIAL'
  | 'NEEDS_BETTER_IMAGE'
  | 'NOT_INBODY_REPORT'
  | 'OPERATIONAL_ERROR';

export type InbodySaveMode = 'INBODY_NEW_VERSION' | 'INBODY_UPDATE_SAME_DATE';

export type InbodyFieldOrigin =
  | 'EXTRACTED'
  | 'USER_EDITED'
  | 'USER_CLEARED'
  | 'PRESERVED_PRIOR';

export interface InbodyObservedField {
  rawText: string | null;
  rawUnit: string | null;
  canonicalValue: string | null;
  origin: InbodyFieldOrigin;
  needsReview: boolean;
  reviewReason: string | null;
}

export interface InbodyExtractionWarning {
  code: string;
  fieldKey: string | null;
  message: string;
}

export interface InbodyHistoryRow {
  at: string;
  weightKg: string;
  smmKg: string;
  pbf: string;
}

export interface InbodyDraftPayload {
  saveMode: InbodySaveMode;
  extractionStatus: InbodyExtractionStatus;
  measuredAt: string | null;
  extractedFields: Record<string, string>;
  observedFields: Record<string, InbodyObservedField>;
  userEditedFields: Record<string, string>;
  userClearedFields: string[];
  preservedPriorFields: Record<string, string>;
  mergedFields: Record<string, string>;
  fieldOrigins: Record<string, InbodyFieldOrigin>;
  historyRows: InbodyHistoryRow[];
  unreadableFields: string[];
  warnings: InbodyExtractionWarning[];
  sameDateSessionConfirmationRequired: boolean;
  sameDateSessionConfirmed: boolean;
  provenance?: {
    mediaId?: string;
    mediaSha256?: string;
    provider?: string;
    model?: string;
    promptVersion?: string;
    schemaVersion?: string;
    extractedAt?: string;
  };
}

export interface WorkflowDecisionRequest {
  expectedRevision: number;
  commandKey: string;
  action: 'ACCEPT' | 'REJECT' | 'CANCEL';
  saveMode?: string;
  templateName?: string;
}

export interface WorkflowCommandResponse {
  draftId: string;
  workflowType: WorkflowType;
  revision: number;
  status: WorkflowDraftStatus;
  operationType: 'PATCH' | 'CLARIFY' | 'ACCEPT' | 'REJECT' | 'CANCEL';
  operationStatus: string;
  timeContext: AgentTimeContext | null;
  resolvedPeriod: AgentResolvedPeriod | null;
  sourceVersions: Record<string, unknown>;
  payload: Record<string, unknown>;
  explanation: string | null;
  missingData: string[];
  clarification: WorkflowClarification | null;
  warnings: string[];
  references: Record<string, unknown>;
  domainResult: Record<string, unknown> | null;
  aiRunId: string | null;
  usage?: {
    modelCalls: number;
    visionCalls: number;
    cacheHits: number;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    latencyMs: number;
    estimatedCostUsd: number | null;
  } | null;
  message: string | null;
}

export interface AiConversationTurn {
  feedback?: { rating: 'UP' | 'DOWN' | null; reason: string | null } | null;
  turnId: string;
  turnIndex: number;
  aiRunId: string | null;
  timeContext?: AgentTimeContext | null;
  provenance?: 'SIMULATED' | null;
  userMessage: string;
  assistantMessage: string | null;
  clarificationQuestion: string | null;
  resultType: AgentResultType | null;
  reasonCode: string | null;
  citations: KnowledgeCitation[];
  proposalDraft: AiProposalDraft | null;
  workflowDraftSummary?: WorkflowDraftSummary | null;
  recognition?: RecognitionSummary | null;
  attachedMediaId?: string | null;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  createdAt: string;
}

export interface AiConversationPage {
  items: AiConversationSummary[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AiConversationDetail {
  conversationId: string;
  actorRole: 'STUDENT' | 'TRAINER' | 'ADMIN';
  subjectId: string | null;
  title: string;
  status: 'ACTIVE' | 'ARCHIVED';
  turns: AiConversationTurn[];
  nextCursor?: string | null;
  hasMore?: boolean;
}
