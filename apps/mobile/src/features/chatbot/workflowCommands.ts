import { aiAgentApi, type AiAgentCallOptions } from '@/services/aiAgentApi';
import type { PlanRangeDay, WorkflowCommandResponse } from '@/types/aiAgent';

export const pendingNotice = 'Máy chủ vẫn đang xử lý. Bạn có thể thử lại thao tác này để kiểm tra kết quả.';

// A successful GET of the old draft cannot establish that a command finished.
// Re-submit the exact request with its original idempotency key to read its receipt.
export async function waitForReceipt(
  execute: () => Promise<WorkflowCommandResponse>,
  current: () => boolean,
): Promise<WorkflowCommandResponse | undefined> {
  let result = await execute();
  for (let retry = 0; result.operationStatus === 'IN_FLIGHT' && retry < 5; retry++) {
    if (!current()) return;
    await new Promise<void>(resolve => setTimeout(resolve, 2000));
    if (!current()) return;
    result = await execute();
  }
  return current() ? result : undefined;
}

function missingTimes(days: Record<string, unknown>, time: string) {
  const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return Object.entries(days).flatMap(([date, value]) => {
    const day = value as PlanRangeDay | undefined;
    if (!day || day.isRestDay || day.explicitOneOffSkip || !Array.isArray(day.exercises)) return [];
    const exerciseOps = day.exercises.flatMap((item, index) => {
      if (!item?.itemId || String(item.time ?? '').trim()) return [];
      const minutes = Math.min(1430, start + index * 10);
      const clock = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
      return [{ op: 'UPDATE_ITEM', itemId: item.itemId, time: clock }];
    });
    return exerciseOps.length ? [{ date, exerciseOps }] : [];
  });
}

export async function setQuickTime(
  draftId: string, revision: number, commandKey: string,
  days: Record<string, unknown>, time: string, batch: boolean,
  options?: AiAgentCallOptions,
) {
  const updates = missingTimes(days, time);
  const requests = batch && updates.length ? [updates] : updates;
  let expectedRevision = revision;
  let index = 0;
  for (const rangeDayUpdates of requests) {
    const response = await aiAgentApi.patchWorkflowDraft(draftId, {
      expectedRevision, commandKey: commandKey + '-t' + (++index),
      patchType: 'EDIT_PLAN_RANGE_DAY', changes: { rangeDayUpdates },
    }, options);
    if (response.operationStatus === 'IN_FLIGHT') return response;
    expectedRevision = response.revision;
  }
  return aiAgentApi.clarifyWorkflowDraft(draftId, {
    expectedRevision, commandKey: commandKey + '-reval',
    clarificationType: 'REVALIDATE_PLAN_RANGE', selection: {},
  }, options);
}
