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
      return 'Dữ liệu nguồn không khớp với bản nháp. Hãy kiểm tra lại giáo án hoặc tạo bản mới trước khi lưu.';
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
      return 'Bộ sinh đã chọn bài không khớp dụng cụ bạn cung cấp. Các lựa chọn vẫn được giữ; bạn có thể thử lại.';
    case 'NO_SUITABLE_EXERCISE_CANDIDATES':
      return 'Chưa tìm được bài tập phù hợp với danh sách dụng cụ này. Bạn có thể bổ sung hoặc chỉnh lại dụng cụ.';
    case 'WF22_DIFFICULTY_EXCEEDS_BEGINNER':
      return 'Bộ sinh đã chọn bài vượt mức kinh nghiệm của bạn. Bạn có thể thử lại để tạo đề xuất khác.';
    case 'WF_CONTEXT_NEEDS_INPUT':
      return 'Chưa đủ dữ liệu phù hợp để tạo giáo án. Các lựa chọn dụng cụ vẫn được giữ lại để bạn kiểm tra hoặc thử lại.';
    default: return code?.startsWith('WF22_')
      ? 'Bộ sinh chưa tạo được giáo án đạt kiểm tra. Các lựa chọn của bạn vẫn được giữ lại; bạn có thể thử lại.' : null;
  }
}

export function rangePreferenceField(draft: WorkflowDraftView): string | null {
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

export function rangeDraftMessage(draft: WorkflowDraftView): string {
  if (draft.status === 'SAVED_TO_LIBRARY') return 'Đã lưu giáo án vào kho.';
  if (draft.status === 'DRAFT_READY') return 'Giáo án đã sẵn sàng. Bạn có thể xem và lưu vào kho.';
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
    case 'equipment': return 'Bạn có những dụng cụ hoặc máy tập nào? Chọn nhiều mục hoặc nhập thêm bên dưới, rồi bấm Tiếp tục.';
    case 'limitations': return 'Bạn có hạn chế vận động nào cần lưu ý không? Bạn có thể chọn mục có sẵn hoặc nhập thêm bên dưới, rồi bấm Tiếp tục.';
  }
  const missing = draft.missingData ?? [];
  const notes: string[] = [];
  if (missing.includes('WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN')) notes.push('Cần kiểm tra giờ của buổi tập đang có để tránh trùng lịch.');
  if (missing.includes('WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW')) notes.push('Cần điều chỉnh các buổi tập cùng nhóm cơ liên tiếp.');
  if (missing.includes('WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW')) notes.push('Các bài tập cần được đối chiếu với hạn chế vận động bạn đã khai báo.');
  return notes.length ? notes.join(' ') : 'Giáo án cần được kiểm tra thêm trước khi lưu.';
}
