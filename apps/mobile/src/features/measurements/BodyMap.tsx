import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path, Polyline } from 'react-native-svg';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { getAuthSessionBinding } from '@/services/apiClient';
import { measurementApi } from '@/services/measurementApi';
import { ApiError } from '@/types/auth';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { bodyMetrics, bodyValueLabel, parseBodyMetric } from './bodyMetricData';
import { BodyFigure } from './BodyFigure';
import { MetricRuler } from './MetricRuler';
import { useBodySnapshot } from './useBodySnapshot';
import { SavedInbodyExport, type SavedInbodyTriggerProps } from './SavedInbodyExport';
import { savedInbodyData } from './inbodySavedData';

function InbodyHeader({ request, busy, disabled, enabled, onOpen }: SavedInbodyTriggerProps) {
  const held = useRef(false);
  return (
    <View style={styles.heading}>
      <Text style={styles.title}>Chỉ số cơ thể</Text>
      <Pressable
        testID="inbody-open-button"
        accessibilityRole="button"
        accessibilityLabel="InBody"
        accessibilityHint="Chạm để nhập chỉ số chuyên sâu. Giữ để mở xác nhận xuất PDF từ số đo đã lưu."
        disabled={!enabled || busy}
        hitSlop={10}
        onPressIn={() => { held.current = false; }}
        delayLongPress={400}
        onLongPress={() => { held.current = true; if (!disabled) request(); }}
        onPress={() => { if (!held.current) onOpen?.(); }}
        style={({ pressed }) => [styles.inbody, pressed && { backgroundColor: '#E9E0F7' }]}
      >
        <Text style={styles.inbodyLabel}>InBody</Text>
      </Pressable>
    </View>
  );
}

export function computeBmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg == null || heightCm == null || !Number.isFinite(weightKg) || !Number.isFinite(heightCm)) {
    return null;
  }
  if (weightKg <= 0 || heightCm <= 0) {
    return null;
  }
  return weightKg / Math.pow(heightCm / 100, 2);
}

export function BodyMap({ onGestureLockChange }: { onGestureLockChange?: (locked: boolean) => void } = {}) {
  const { user, activeCapability, privateGate } = useAuth();
  const shell = useStudentTabShell();
  const router = useRouter();
  const client = useQueryClient();
  const ownStudent = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const active = (!shell || shell.activeTab === 'profile') && ownStudent;
  const snapshot = useBodySnapshot(user?.id ?? '', active);
  const isLive = useDiaryScope(`body-map:${user?.id ?? ''}`, active);
  const isOwner = useDiaryScope(`body-map-owner:${user?.id ?? ''}`, activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile));
  const [selected, setSelected] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const sending = useRef(false);
  const acquire = shell?.acquireSwipeLock; const release = shell?.releaseSwipeLock;
  const lock = useCallback((locked: boolean) => { if (locked) acquire?.('body-ruler'); else release?.('body-ruler'); }, [acquire, release]);
  useEffect(() => { if (!selected || !active) return; acquire?.('body-manual'); return () => release?.('body-manual'); }, [selected, active, acquire, release]);
  useEffect(() => () => { release?.('body-ruler'); onGestureLockChange?.(false); }, [release, onGestureLockChange]);
  const closeSheet = () => {
    if (sending.current) return;
    setConfirmingDelete(false);
    setError('');
    setSelected(null);
  };
  const open = (code: string, preview?: number) => {
    if (selected || !isLive() || sending.current) return;
    const field = bodyMetrics.find(item => item.code === code);
    setConfirmingDelete(false);
    setSelected(code);
    setInput(field ? String(preview ?? snapshot.value(code, field.unit) ?? '') : '');
    setError('');
  };
  const removeMeasurement = async (id: string) => {
    if (privateGate || !isLive() || sending.current || uncertain) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const binding = getAuthSessionBinding();
    try {
      await measurementApi.deleteMeasurement(id, { ...binding, shouldContinue: isLive });
      if (!isOwner()) return;
      setConfirmingDelete(false);
      setSelected(null);
      await client.invalidateQueries({ queryKey: snapshot.prefix });
      if (!isOwner()) return;
      await client.invalidateQueries({ queryKey: ['daily-diary', 'weight-7d', user?.id] });
    } catch (failure) {
      if (!isOwner()) return;
      const definitive = failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408, 429].includes(failure.status);
      setError(definitive ? 'Không xóa được số đo này. Vui lòng tải lại và thử lại.' : 'Chưa xóa được số đo do lỗi kết nối. Bạn có thể thử lại.');
    } finally {
      sending.current = false;
      if (isOwner()) setBusy(false);
    }
  };
  const [savingMetric, setSavingMetric] = React.useState<{ code: string; value: number } | null>(null);
  const save = async (code: string, value: number) => {
    if (privateGate || !isLive() || sending.current || uncertain) return;
    const field = bodyMetrics.find(item => item.code === code);
    const metric = snapshot.definitions.find(item => item.code === code);
    if (!field || !metric || metric.defaultUnitCode !== field.unit || parseBodyMetric(String(value), metric) === null) { setError('Chỉ số hoặc đơn vị chưa được hỗ trợ.'); return; }
    if (code === 'WEIGHT') {
      if (value < (metric.validMin ?? 20) || value > (metric.validMax ?? 500)) return;
      value = Math.round(value * 10) / 10;
    }
    sending.current = true; setSavingMetric({ code, value }); setBusy(true); setError('');
    const binding = getAuthSessionBinding();
    const measuredAt = new Date().toISOString();
    try {
      await measurementApi.recordMeasurement({ metricCode: code, numericValue: value, unitCode: field.unit, measuredAt, methodCode: code === 'WEIGHT' ? 'USER_SCALE' : 'TAPE_MEASURE' }, { ...binding, shouldContinue: isLive });
      if (!isOwner()) return;
      setSelected(null);
      await client.invalidateQueries({ queryKey: snapshot.prefix });
      if (!isOwner()) return;
      await client.invalidateQueries({ queryKey: ['daily-diary', 'weight-7d', user?.id] });
    } catch (failure) {
      if (!isOwner()) return;
      const definitive = failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408, 429].includes(failure.status);
      if (!definitive && code === 'WEIGHT') {
        try {
          const history = await measurementApi.getMeasurements({metricCode:code,sort:'desc',size:100,page:0}, {...binding,shouldContinue:isOwner});
          if (!isOwner()) return;
          if (history.content.some(row => row.validationStatus === 'VALID' && !row.supersededById &&
            Date.parse(row.measuredAt) === Date.parse(measuredAt) && row.unitCode === field.unit && row.numericValue === value)) {
            setSelected(null);
            await Promise.all([client.invalidateQueries({queryKey:snapshot.prefix}),client.invalidateQueries({queryKey:['daily-diary','weight-7d',user?.id]})]);
            return;
          }
        } catch { /* The first command may still commit. Never replay it automatically. */ }
      }
      if (!isOwner()) return;
      setUncertain(!definitive);
      setError(definitive ? 'Không lưu được số đo. Giá trị đã lưu được giữ nguyên.' : 'Chưa xác định được kết quả lưu. Kiểm tra lịch sử trước khi ghi thêm để tránh trùng số đo.');
    } finally { sending.current = false; if (isOwner()) { setBusy(false); setSavingMetric(null); } }
  };
  const selectedField = bodyMetrics.find(item => item.code === selected);
  const selectedDefinition = snapshot.definitions.find(item => item.code === selected);
  const selectedQuery = snapshot.queries[snapshot.definitions.findIndex(item => item.code === selected)];
  const selectedRow = selected ? snapshot.rows[selected] : undefined;
  const selectedRowValue = selected && selectedField ? snapshot.value(selected, selectedField.unit) : null;
  const savedAtLabel = formatInstantVietnam(selectedRow?.measuredAt);
  const ready = active && !privateGate && !snapshot.catalog.isPending && !snapshot.catalog.isError && !busy && !uncertain;
  const ruler = (code: 'WEIGHT' | 'HEIGHT') => {
    const field = bodyMetrics.find(item => item.code === code)!;
    const metric = snapshot.definitions.find(item => item.code === code);
    const reading = snapshot.queries[snapshot.definitions.findIndex(item => item.code === code)];
    return (
      <MetricRuler
        label={field.label}
        value={snapshot.value(code, field.unit)}
        pendingValue={savingMetric?.code === code ? savingMetric.value : undefined}
        min={metric?.validMin ?? (code === 'WEIGHT' ? 20 : 50)}
        max={metric?.validMax ?? (code === 'WEIGHT' ? 500 : 260)}
        vertical={code === 'HEIGHT'}
        disabled={!!selected || !ready || !metric || !reading || reading.isPending || reading.isError || metric.defaultUnitCode !== field.unit}
        isCurrent={isLive}
        onPreviewLock={lock}
        onScrollLock={onGestureLockChange}
        onManual={() => open(code)}
        onCommit={value => {
          if (!ready || selected || reading?.isError || reading?.isPending) return;
          if (code === 'WEIGHT') {
            if (value !== snapshot.value(code,'KG')) void save(code, value);
          }
          else open(code, value);
        }}
      />
    );
  };

  const heightIdx = snapshot.definitions.findIndex(item => item.code === 'HEIGHT');
  const weightIdx = snapshot.definitions.findIndex(item => item.code === 'WEIGHT');
  const heightReading = heightIdx >= 0 ? snapshot.queries[heightIdx] : undefined;
  const weightReading = weightIdx >= 0 ? snapshot.queries[weightIdx] : undefined;
  const measurementsReady =
    ownStudent &&
    !snapshot.catalog.isPending &&
    !snapshot.catalog.isError &&
    heightReading != null &&
    weightReading != null &&
    !heightReading.isPending &&
    !heightReading.isError &&
    !weightReading.isPending &&
    !weightReading.isError;
  const bmi = measurementsReady
    ? computeBmi(snapshot.value('WEIGHT', 'KG'), snapshot.value('HEIGHT', 'CM'))
    : null;
  const bmiDisplay = bmi != null
    ? bmi.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : '—';

  return (
    <View testID="gymstar-body-map" style={styles.root}>
      <SavedInbodyExport
        data={savedInbodyData(user?.displayName ?? '', snapshot.rows, snapshot.report?.isError ? null : snapshot.report?.data)}
        enabled={active}
        isCurrent={isLive}
        loading={Boolean(snapshot.report?.isPending) || (!snapshot.report?.data?.id && (snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending)))}
        failed={Boolean(snapshot.report?.isError) || (!snapshot.report?.data?.id && (snapshot.catalog.isError || snapshot.queries.some(query => query.isError)))}
        trigger={InbodyHeader}
        onOpen={() => { if (isLive()) router.push('/inbody' as never); }}
      />
      {ownStudent && snapshot.catalog.isPending ? (
        <ActivityIndicator accessibilityLabel="Đang tải chỉ số" color={palette.primary} />
      ) : ownStudent && snapshot.catalog.isError ? (
        <View style={styles.errorRow}>
          <Text accessibilityRole="alert" style={styles.note}>Không tải được danh mục chỉ số.</Text>
          <AppButton isDark={false} label="Thử lại chỉ số" variant="secondary" onPress={() => void snapshot.catalog.refetch()} />
        </View>
      ) : null}
      <View style={styles.figureRow}>
        <View style={styles.figure}>
          <BodyFigure onSelect={open} selectedCode={active ? selected : null} />
          {bodyMetrics.slice(0, 7).map(field => {
            const isSelected = active && selected === field.code;
            return (
              <Pressable
                key={field.code}
                accessibilityRole="button"
                accessibilityState={{ disabled: !active, selected: isSelected }}
                disabled={!active}
                accessibilityLabel={`${field.label}: ${bodyValueLabel(snapshot.value(field.code, field.unit))} ${field.symbol}. Nhập số đo.`}
                onPress={() => open(field.code)}
                style={[
                  styles.callout,
                  {
                    top: `${field.top}%`,
                    ...(field.side === 'left' ? { left: 0 } : { right: 0, alignItems: 'flex-end' }),
                  },
                ]}
              >
                <Text style={[styles.calloutName, isSelected && { color: palette.primary, fontWeight: '600' }]}>{field.label}</Text>
                <Text style={[styles.value, isSelected && { color: palette.primary }]}>
                  {bodyValueLabel(snapshot.value(field.code, field.unit))}
                  <Text style={styles.unit}> {field.symbol}</Text>
                </Text>
              </Pressable>
            );
          })}
        </View>
        {ruler('HEIGHT')}
      </View>
      {ruler('WEIGHT')}
      {busy ? <Text accessibilityLiveRegion="polite" style={styles.hint}>Đang ghi số đo…</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {snapshot.queries.some(query => query.isError) ? (
        <Text accessibilityRole="alert" style={styles.hint}>Một số chỉ số chưa tải được. Mở lịch sử để kiểm tra.</Text>
      ) : null}
      {!ownStudent ? (
        <Text style={styles.hint}>Chuyển sang hồ sơ Học viên để xem hoặc ghi chỉ số của bạn.</Text>
      ) : null}
      <Pressable
        testID="body-bmi-row"
        accessibilityRole="button"
        accessibilityLabel={`BMI: ${bmiDisplay}. Chạm để mở lịch sử số đo cơ thể.`}
        disabled={!ownStudent}
        onPress={() => router.push('/measurements' as never)}
        style={({ pressed }) => [styles.bmiRow, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.bmiLabel}>BMI</Text>
        <Text testID="body-bmi-value" style={styles.bmiValue}>{bmiDisplay}</Text>
      </Pressable>
      {selected && active ? (
        <GymStarSheet
          title={selectedField?.label ?? 'Chỉ số cơ thể'}
          onClose={closeSheet}
          headerAction={
            <Pressable
              testID="body-sheet-history"
              accessibilityRole="button"
              accessibilityLabel="Lịch sử số đo"
              disabled={busy}
              onPress={() => {
                if (sending.current) return;
                const code = selected;
                setConfirmingDelete(false);
                setSelected(null);
                router.push(`/measurements?metricCode=${encodeURIComponent(code)}&lockedMetric=1` as never);
              }}
              style={({ pressed }) => [styles.historyIconBtn, pressed && { backgroundColor: '#EFEAFF' }, busy && { opacity: 0.5 }]}
            >
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden>
                <Path d="M3 12a9 9 0 1 0 3-6.7L3 8" stroke={palette.primary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
                <Polyline points="3 3 3 8 8 8" stroke={palette.primary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
                <Circle cx={12} cy={12} r={0.5} fill={palette.primary} />
                <Polyline points="12 7 12 12 15.5 14" stroke={palette.primary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </Pressable>
          }
        >
          {!selectedDefinition || selectedDefinition.defaultUnitCode !== selectedField?.unit ? (
            <Text style={styles.note}>Chỉ số này chưa được hỗ trợ. Các số đo hiện có được giữ nguyên.</Text>
          ) : (
            <>
              <View style={styles.inputWrap}>
                <TextInput
                  accessibilityLabel={`Nhập ${selectedField?.label}`}
                  value={input}
                  onChangeText={setInput}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    if (selected !== 'WEIGHT' || confirmingDelete || busy || uncertain) return;
                    const value = parseBodyMetric(input, selectedDefinition);
                    if (value === null) setError('Nhập cân nặng trong khoảng hợp lệ.');
                    else void save(selected, value);
                  }}
                  editable={!busy && !uncertain}
                  placeholder="Nhập số đo"
                  placeholderTextColor={palette.textSecondary}
                  style={styles.inputField}
                />
                <Text style={styles.inputUnit}>{selectedField?.symbol}</Text>
              </View>
              <AppButton
                isDark={false}
                label="Lưu số đo"
                loading={busy && !confirmingDelete}
                disabled={uncertain || confirmingDelete || !selectedQuery || selectedQuery.isPending || selectedQuery.isError}
                onPress={() => {
                  const value = parseBodyMetric(input, selectedDefinition);
                  if (value === null) setError('Nhập số trong khoảng hợp lệ của chỉ số. Để trống không xóa dữ liệu.');
                  else void save(selected, value);
                }}
              />
              {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
              <Text testID="body-last-saved" style={styles.note}>
                {savedAtLabel ? `Đã lưu gần nhất: ${savedAtLabel}` : 'Chưa có số đo'}
              </Text>
            </>
          )}
          {selectedRow ? (
            confirmingDelete ? (
              <View testID="body-delete-confirm" style={styles.deleteConfirmBox}>
                <Text style={styles.deleteConfirmTitle}>
                  {`Xóa số đo ${selectedField?.label ?? ''} (${bodyValueLabel(selectedRowValue)} ${selectedField?.symbol ?? ''})?`}
                </Text>
                <Text style={styles.note}>
                  Bản ghi hiện tại sẽ bị vô hiệu hóa; các bản ghi lịch sử khác và bộ phận khác vẫn được giữ nguyên.
                </Text>
                <View style={styles.deleteConfirmActions}>
                  <Pressable
                    testID="body-delete-cancel"
                    accessibilityRole="button"
                    accessibilityLabel="Hủy xóa"
                    disabled={busy}
                    onPress={() => {
                      if (sending.current) return;
                      setConfirmingDelete(false);
                      setError('');
                    }}
                    style={({ pressed }) => [styles.deleteCancelBtn, pressed && { opacity: 0.75 }]}
                  >
                    <Text style={styles.deleteCancelText}>Hủy</Text>
                  </Pressable>
                  <Pressable
                    testID="body-delete-confirm-btn"
                    accessibilityRole="button"
                    accessibilityLabel="Xác nhận xóa"
                    disabled={busy}
                    onPress={() => void removeMeasurement(selectedRow.id)}
                    style={({ pressed }) => [styles.deleteConfirmBtn, pressed && { opacity: 0.85 }, busy && { opacity: 0.6 }]}
                  >
                    <Text style={styles.deleteConfirmBtnText}>{busy ? 'Đang xóa…' : 'Xác nhận xóa'}</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <AppButton
                isDark={false}
                label="Xóa"
                variant="secondary"
                disabled={busy || uncertain}
                onPress={() => {
                  setError('');
                  setConfirmingDelete(true);
                }}
              />
            )
          ) : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: 15, marginHorizontal: -8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 8, marginBottom: 5 },
  title: { ...typography.h3, fontSize: 17, fontWeight: '700', color: palette.textPrimary },
  inbody: {
    borderWidth: 1,
    borderColor: '#E2D9F0',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#F1EBF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inbodyLabel: { ...typography.caption, fontSize: 12, fontWeight: '600', color: '#8E79AD' },
  errorRow: { marginHorizontal: 8, marginTop: 8, gap: 8 },
  figureRow: { flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 16, paddingLeft: 8 },
  figure: { flex: 1, aspectRatio: 340 / 470, position: 'relative' },
  callout: { position: 'absolute', width: '32%', minHeight: 44, justifyContent: 'center', paddingBottom: 4 },
  calloutName: { ...typography.caption, fontSize: 12, fontWeight: '400', color: '#A499AF', marginBottom: 1 },
  note: { ...typography.caption, color: palette.textSecondary },
  value: { ...typography.h3, fontSize: 19, fontWeight: '600', letterSpacing: -0.5, color: '#94869E' },
  unit: { ...typography.caption, fontSize: 11, color: '#B0A5B8', fontWeight: '400' },
  hint: { ...typography.caption, fontSize: 11, color: '#AFA4B9', textAlign: 'center', marginTop: 19, marginHorizontal: 8 },
  bmiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    marginHorizontal: 14,
    paddingTop: 12,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: '#EEE8F3',
  },
  bmiLabel: { ...typography.bodySmall, fontSize: 13, color: '#9C8EAA' },
  bmiValue: { ...typography.label, fontSize: 15, fontWeight: '700', color: '#756886' },
  historyIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F5F1FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    gap: 8,
  },
  inputField: {
    ...typography.body,
    flex: 1,
    minHeight: 44,
    color: palette.textPrimary,
  },
  inputUnit: {
    ...typography.label,
    fontSize: 14,
    color: palette.textSecondary,
  },
  deleteConfirmBox: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F1CBD2',
    backgroundColor: '#FFF4F6',
    gap: 10,
  },
  deleteConfirmTitle: {
    ...typography.label,
    fontSize: 14,
    color: '#A1273A',
  },
  deleteConfirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  deleteCancelBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  deleteCancelText: {
    ...typography.label,
    fontSize: 14,
    color: palette.textPrimary,
  },
  deleteConfirmBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#CD3F53',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  deleteConfirmBtnText: {
    ...typography.label,
    fontSize: 14,
    color: '#FFFFFF',
  },
  error: { ...typography.bodySmall, color: palette.dangerText, marginHorizontal: 8, marginTop: 6 },
});
