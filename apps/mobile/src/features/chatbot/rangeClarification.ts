import type { WorkflowDraftView } from '@/types/aiAgent';

// These failures have a terminal receipt. A new attempt needs a new command key.
// Transport failures retain their original key until the outcome is known.
export function invalidGeneratedRange(code?: string): boolean {
  return code === 'WF_GENERATOR_OUTPUT_INVALID' || code === 'WF_PROVIDER_INVALID_OUTPUT';
}

export function rangeCommandError(code?: string): string | null {
  switch (code) {
    case 'WF_SOURCE_VERSION_DRIFT':
    case 'WF_SOURCE_VERSION_CONFLICT':
      return 'Thông tin đã thay đổi từ khi bạn tạo bản nháp. Hãy kiểm tra lại giáo án trước khi lưu.';
    case 'WF_FEATURE_DISABLED':
      return 'Tính năng này đang tắt. Bạn vẫn có thể xem lại bản nháp.';
    case 'WF_PROVIDER_INVALID_OUTPUT':
    case 'WF_GENERATOR_OUTPUT_INVALID':
      return 'Lịch do AI tạo chưa khớp yêu cầu. Mình đã giữ bản nháp. Bạn có thể thử tạo lại.';
    case 'WF_BUDGET_EXCEEDED':
    case 'WF_PROVIDER_TIMEOUT':
      return 'Đã hết thời gian tạo giáo án. Hãy thử lại.';
    case 'WF_PROVIDER_ERROR':
      return 'Dịch vụ tạo giáo án đang bận. Hãy thử lại sau.';
    case 'WF22_MISSING_REQUIRED_EQUIPMENT':
    case 'WF22_MISSING_ALTERNATIVE_EQUIPMENT':
    case 'WF22_BODYWEIGHT_NOT_ALLOWED':
      return 'Một số bài tập cần dụng cụ khác với lựa chọn của bạn. Mình đã giữ các lựa chọn để bạn thử lại.';
    case 'NO_SUITABLE_EXERCISE_CANDIDATES':
      return 'Chưa tìm được bài tập phù hợp với danh sách dụng cụ này. Bạn có thể bổ sung hoặc chỉnh lại dụng cụ.';
    case 'WF22_DIFFICULTY_EXCEEDS_BEGINNER':
      return 'Một số bài tập có độ khó vượt mức kinh nghiệm của bạn. Bạn có thể thử lại để tạo đề xuất khác.';
    case 'WF_CONTEXT_NEEDS_INPUT':
      return 'Chưa đủ dữ liệu phù hợp để tạo giáo án. Các lựa chọn dụng cụ vẫn được giữ lại để bạn kiểm tra hoặc thử lại.';
    default: return code?.startsWith('WF22_')
      ? 'Giáo án chưa đạt yêu cầu. Mình đã giữ các lựa chọn để bạn thử lại.' : null;
  }
}

export function rangePreferenceField(draft: WorkflowDraftView): string | null {
  if (draft.missingData?.includes('WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW')) return null;
  if (draft.clarification?.graphAction === 'ASK_GOAL' ||
      draft.clarification?.graphAction === 'ASK_ALLERGY') return null;
  if (draft.clarification?.graphAction === 'ASK_SCHEDULE') return 'preferredDaysPerWeek';
  const missing = draft.missingData ?? [];
  const prefs = (draft.payload?.preferences ?? {}) as Record<string, unknown>;
  for (const field of ['preferredDaysPerWeek', 'preferredSessionMinutes', 'equipment', 'limitations']) {
    if (missing.includes(field)) return field;
  }
  // Validation findings are a different stage; do not ask preferences again.
  if (missing.some(key => key.startsWith('WF22_'))) {
    return missing.includes('WF22_LIMITATIONS_UNKNOWN') ? 'limitations' : null;
  }
  if (prefs.preferredDaysPerWeek == null) return 'preferredDaysPerWeek';
  if (prefs.preferredSessionMinutes == null) return 'preferredSessionMinutes';
  if ((!Array.isArray(prefs.equipment) || prefs.equipment.length === 0) && prefs.bodyweightOnly !== true) return 'equipment';
  if (prefs.noLimitations !== true && (!Array.isArray(prefs.limitations) || prefs.limitations.length === 0)) return 'limitations';
  return null;
}

// Always prefer the latest server question after a chip or a review. The
// originating turn may predate several revisions, including the whole workout.
export function graphPrompt(draft?: WorkflowDraftView | null): string | null {
  if (draft?.status !== 'NEEDS_INPUT' ||
      !['PLAN_RANGE_CREATE', 'NUTRITION_MEAL_PLAN'].includes(draft.workflowType) ||
      (draft.latestRevision != null && draft.latestRevision > draft.revision)) return null;
  if (draft.missingData?.includes('WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW')) return null;
  const clar = draft.clarification;
  if (!clar?.graphAction || !['ASK_GOAL', 'ASK_ALLERGY', 'ASK_WORKOUT', 'ASK_SCHEDULE', 'RETRY'].includes(clar.graphAction)) return null;
  const message = clar.message?.trim();
  if (!message) return null;
  if (clar.graphAction !== 'ASK_GOAL' && clar.graphAction !== 'ASK_WORKOUT') return message;
  return concisePlanPrompt(message, draft);
}

// Historical turns no longer have an actionable draft. Apply the same wording
// to standard questions before and after their controls disappear.
export function concisePlanPrompt(message: string, draft?: WorkflowDraftView): string {
  const workout = 'Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao nhiêu phút? Bạn có dụng cụ tập nào?';
  if (message === workout) {
    if (!draft) return 'Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao lâu?';
    if (draft.workflowType !== 'PLAN_RANGE_CREATE' ||
        draft.clarification?.clarificationType !== 'PROVIDE_RANGE_PREFERENCES') return message;
    const prefs = draft.payload?.preferences as Record<string, unknown> | undefined;
    switch (rangePreferenceField(draft)) {
      case 'preferredDaysPerWeek': return prefs?.preferredSessionMinutes == null
        ? 'Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao lâu?' : 'Bạn muốn tập mấy buổi mỗi tuần?';
      case 'preferredSessionMinutes': return 'Mỗi buổi bạn muốn tập bao lâu?';
      case 'equipment': return 'Bạn có những dụng cụ nào để tập?';
      case 'limitations': return 'Bạn có hạn chế vận động nào cần lưu ý không?';
      default: return message;
    }
  }
  return message
    .replace(/Bạn muốn tăng cơ, giảm mỡ, giữ cân hay có mục tiêu khác\?$/i, 'Mục tiêu của bạn là gì?')
    .replace(/Bạn muốn thực đơn hỗ trợ tăng cơ, giảm mỡ, giữ cân hay ăn cân bằng\?$/i,
      'Mục tiêu của bạn khi lên thực đơn là gì?');
}

// Only show a preservation claim for the exact revision confirmed by Spring.
export function scheduleEditMessage(draft?: WorkflowDraftView | null): string | null {
  if (draft?.workflowType !== 'PLAN_RANGE_CREATE' || draft.status !== 'DRAFT_READY' ||
      draft.revision < draft.latestRevision || draft.payload.validationStatus !== 'PASSED' ||
      draft.payload.validatedRevision !== draft.revision) return null;
  const edit = draft.payload.scheduleEdit as Record<string, unknown> | undefined;
  if (edit?.kind !== 'EXCLUDE_WEEKDAY' || edit.revision !== draft.revision) return null;
  const menu = draft.payload.nutritionPlan as Record<string, unknown> | undefined;
  const kept = edit.mealsPreserved === true && menu?.validatedRevision === draft.revision &&
    menu.mealPlanValidationPending === false && ['VALIDATED', 'UNVERIFIED'].includes(String(menu.validationStatus));
  return kept ? 'Đã giảm còn 6 buổi tập mỗi tuần và giữ nguyên thực đơn.'
    : 'Đã giảm còn 6 buổi tập mỗi tuần. Các buổi còn lại vẫn giữ nguyên.';
}

export function rangeDraftMessage(draft: WorkflowDraftView): string {
  if (draft.status === 'SAVED_TO_LIBRARY') return 'Đã lưu giáo án vào kho.';
  if (draft.status === 'DRAFT_READY') return scheduleEditMessage(draft) ?? 'Giáo án đã sẵn sàng. Bạn có thể xem và lưu vào kho.';
  const next = graphPrompt(draft);
  if (next) return next;
  const field = rangePreferenceField(draft);
  const prompts = draft.clarification?.prompts;
  if (Array.isArray(prompts)) {
    const pending = prompts.find(p => p.field === 'scheduleResolution');
    if (pending) return pending.question;
    if (field === 'preferredDaysPerWeek' || field === 'preferredSessionMinutes') {
      const prompt = prompts.find(p => p.field === field);
      if (prompt?.question) return prompt.question;
    }
  }
  switch (field) {
    case 'preferredDaysPerWeek': return 'Bạn muốn tập mấy buổi mỗi tuần?';
    case 'preferredSessionMinutes': return 'Mỗi buổi bạn muốn tập khoảng bao nhiêu phút?';
    case 'equipment': return 'Bạn có những dụng cụ nào để tập?';
    case 'limitations': return 'Bạn có hạn chế vận động nào cần lưu ý không?';
  }
  const missing = draft.missingData ?? [];
  const notes: string[] = [];
  if (missing.includes('WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN')) notes.push('Cần kiểm tra giờ của buổi tập đang có để tránh trùng lịch.');
  if (missing.includes('WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW')) notes.push('Cần điều chỉnh các buổi tập cùng nhóm cơ liên tiếp.');
  if (missing.includes('WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW')) notes.push('Các bài tập cần được đối chiếu với hạn chế vận động bạn đã khai báo.');
  return notes.length ? notes.join(' ') : 'Giáo án cần được kiểm tra thêm trước khi lưu.';
}
