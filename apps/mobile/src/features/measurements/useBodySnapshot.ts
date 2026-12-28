import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { getLatestInbodyReport, type SavedInbodyReport } from '@/services/inbodyReportApi';
import { measurementApi } from '@/services/measurementApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { Measurement } from '@/types/measurement';
import { bodyMetrics, validMetricValue } from './bodyMetricData';

export const snapshotCodes = [...bodyMetrics.map(metric => metric.code), 'BODY_FAT_PERCENTAGE', 'BMI', 'VISCERAL_FAT'] as readonly string[];
export async function latestValidMeasurement(code: string, binding = getAuthSessionBinding(), signal?: AbortSignal): Promise<Measurement | null> {
  const live = () => { const now = getAuthSessionBinding(); return !signal?.aborted && now.authEpoch === binding.authEpoch && now.capabilityEpoch === binding.capabilityEpoch; };
  const assertLive = () => { if (!live()) { const error = new Error('Phiên đọc chỉ số đã thay đổi.'); error.name = 'AbortError'; throw error; } };
  for (let page = 0; ; page++) {
    assertLive();
    const result = await measurementApi.getMeasurements({ metricCode: code, size: 20, sort: 'desc', page }, { ...binding, shouldContinue: live });
    assertLive();
    const row = result.content.find(item => item.metricCode === code && !item.supersededById && item.validationStatus === 'VALID' && item.numericValue != null && Number.isFinite(item.numericValue));
    if (row) return row;
    if (!result.hasMore || !result.content.length) return null;
  }
}
export function useBodySnapshot(actor: string, enabled: boolean) {
  const binding = getAuthSessionBinding();
  const client = useQueryClient();
  const reportKey = ['inbody-report', actor, binding.authEpoch, binding.capabilityEpoch];
  const report = useQuery({ queryKey: reportKey, queryFn: ({ signal }) => getLatestInbodyReport(binding, signal), enabled, gcTime: 0, retry: false });
  useFocusEffect(useCallback(() => {
    if (enabled) void client.invalidateQueries({ queryKey: ['inbody-report', actor, binding.authEpoch, binding.capabilityEpoch], exact: true });
  }, [client, actor, binding.authEpoch, binding.capabilityEpoch, enabled]));
  const prefix = ['body-snapshot', actor, binding.authEpoch, binding.capabilityEpoch];
  const catalog = useQuery({ queryKey: [...prefix, 'catalog'], queryFn: () => measurementApi.getMetricDefinitions(), enabled, gcTime: 0 });
  const definitions = catalog.isError ? [] : catalog.data?.filter(metric => metric.isActive && metric.valueType === 'NUMERIC' && snapshotCodes.includes(metric.code)) ?? [];
  const queries = useQueries({ queries: definitions.map(metric => ({ queryKey: [...prefix, metric.code], queryFn: ({ signal }) => latestValidMeasurement(metric.code, binding, signal), enabled, gcTime: 0 })) });
  const rows = Object.fromEntries(definitions.map((metric, index) => [metric.code, queries[index].isError ? undefined : queries[index].data ?? undefined]));
  const applySavedReport = async (saved: SavedInbodyReport) => {
    await client.cancelQueries({queryKey: reportKey, exact: true});
    const current = getAuthSessionBinding();
    if (current.authEpoch !== binding.authEpoch || current.capabilityEpoch !== binding.capabilityEpoch) return;
    client.setQueryData<SavedInbodyReport>(reportKey, previous =>
      previous && previous.version > saved.version ? previous : saved);
  };
  return { catalog, definitions, queries, rows, report, applySavedReport, value: (code: string, unit: string) => validMetricValue(rows[code], unit), prefix };
}
