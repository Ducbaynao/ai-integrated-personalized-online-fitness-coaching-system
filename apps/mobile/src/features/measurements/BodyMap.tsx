import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Reveal } from '@/features/chat/MotionSurface';
import { CorrectMeasurementModal } from './components/CorrectMeasurementModal';
import { Measurement } from '@/types/measurement';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppIcon } from '@/design-system/components/AppIcon';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { getAuthSessionBinding } from '@/services/apiClient';
import { measurementApi } from '@/services/measurementApi';
import { ApiError } from '@/types/auth';
import { readingTime } from './readingTime';
import { bodyMetrics, bodyValueLabel, parseBodyMetric, validMetricValue } from './bodyMetricData';
import { BodyFigure } from './BodyFigure';
import { MetricRuler } from './MetricRuler';
import { useBodySnapshot } from './useBodySnapshot';
import { SavedInbodyExport, type SavedInbodyTriggerProps } from './SavedInbodyExport';
import { savedInbodyData } from './inbodySavedData';

function InbodyHeader({ request, busy, disabled, enabled, onOpen }: SavedInbodyTriggerProps) {
  const held = useRef(false);
  return (
    <View style={styles.heading}>

      <Pressable
        testID="inbody-open-button"
        accessibilityRole="button"
        accessibilityLabel="InBody"
        accessibilityHint="Chạm để nhập chỉ số chuyên sâu. Giữ để mở xác nhận xuất PDF từ số đo đã lưu."
        disabled={!enabled || busy}
        hitSlop={3}
        onPressIn={() => { held.current = false; }}
        delayLongPress={400}
        onLongPress={() => { held.current = true; if (!disabled) request(); }}
        onPress={() => { if (!held.current) onOpen?.(); }}
        style={({ pressed }) => [styles.menu, pressed && { backgroundColor: '#E9E0F7' }]}
      >

        <Text style={styles.actionLabel}>InBody</Text>
        <AppIcon name="chevron" color={palette.primary} size={15} />
      </Pressable>
      {!disabled ? <Pressable accessibilityRole="button" disabled={busy} onPress={request} style={styles.action}>
        <Text style={styles.actionLabel}>Xuất PDF</Text>
      </Pressable> : null}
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
  const [editing, setEditing] = useState<Measurement | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showCorrected, setShowCorrected] = useState(false);
  const [saved, setSaved] = useState('');
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(''), 1800);
    return () => clearTimeout(timer);
  }, [saved]);
  const journal = useInfiniteQuery({
    queryKey: [...snapshot.prefix, 'journal', selected],
    enabled: active && !!selected,
    gcTime: 0, retry: false, initialPageParam: 0,
    queryFn: ({pageParam, signal}) => measurementApi.getMeasurements({
      metricCode: selected!, size: 20, page: pageParam, sort: 'desc',
    }, {...getAuthSessionBinding(), shouldContinue: () => isLive() && !signal.aborted}),
    getNextPageParam: (last, pages) => last?.hasMore ? pages.length : undefined,
  });
  const entries = journal.data?.pages.flatMap(page => page?.content ?? []).filter(row =>
    row.metricCode === selected && (showCorrected || (!row.supersededById && row.validationStatus !== 'SUPERSEDED'))) ?? [];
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
    setShowAll(false);
    setShowCorrected(false);
    setSelected(code);
    setInput(field ? String(preview ?? snapshot.value(code, field.unit) ?? '').replace('.', ',') : '');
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
      setSaved('Đã lưu ' + field.label.toLowerCase());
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
  const savedAtLabel = selectedRow ? readingTime(selectedRow.measuredAt, user?.timezone) : null;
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
      <View style={styles.header}>
        <Text style={styles.title}>{user?.capabilities?.canCoach ? 'Số đo của tôi' : 'Số đo cơ thể'}</Text>
      <SavedInbodyExport
        data={savedInbodyData(user?.displayName ?? '', snapshot.rows, snapshot.report?.isError ? null : snapshot.report?.data)}
        enabled={active}
        isCurrent={isLive}
        loading={Boolean(snapshot.report?.isPending) || (!snapshot.report?.data?.id && (snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending)))}
        failed={Boolean(snapshot.report?.isError) || (!snapshot.report?.data?.id && (snapshot.catalog.isError || snapshot.queries.some(query => query.isError)))}
        trigger={InbodyHeader}
        onOpen={() => { if (isLive()) router.push('/inbody' as never); }}
      />
      </View>
      {ownStudent && snapshot.catalog.isPending ? (
        <ActivityIndicator accessibilityLabel="Đang tải chỉ số" color={palette.primary} />
      ) : ownStudent && snapshot.catalog.isError ? (
        <View style={styles.errorRow}>
          <Text accessibilityRole="alert" style={styles.note}>Không tải được danh mục chỉ số.</Text>
          <AppButton isDark={false} label="Thử lại chỉ số" variant="secondary" onPress={() => void snapshot.catalog.refetch()} />
        </View>
      ) : null}

      <Reveal y={12} duration={300} style={styles.detail}>
        <View style={styles.figureRow}>
          <View style={styles.figure}>
            <BodyFigure onSelect={open} selectedCode={active ? selected : null} />
            {bodyMetrics.slice(0, 7).map(field => {
              const isSelected = active && selected === field.code;
              return (
                <Pressable
                  key={field.code}
                  testID={`body-region-${field.code}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !active, selected: isSelected }}
                  disabled={!active}
                  accessibilityLabel={`${field.label}: ${bodyValueLabel(snapshot.value(field.code, field.unit))} ${field.symbol}. Nhập số đo.`}
                  onPress={() => open(field.code)}
                  style={({pressed}) => [
                    styles.callout, pressed && styles.pressed,
                    {
                      top: `${field.top}%`,
                      ...(field.side === 'left' ? { left: 0 } : { right: 0, alignItems: 'flex-end' }),
                    },
                  ]}
                >
                  <Text style={[styles.calloutName, isSelected && { color: palette.primary, fontWeight: '600' }]}>{field.label}</Text>
                  {snapshot.value(field.code, field.unit) == null ? (
                    <Text style={styles.addLabel}>{ready ? '＋ Thêm' : '—'}</Text>
                  ) : <Text style={[styles.value, isSelected && { color: palette.primary }]}>
                    {bodyValueLabel(snapshot.value(field.code, field.unit))}
                    <Text style={styles.unit}> {field.symbol}</Text>
                  </Text>}
                </Pressable>
              );
            })}
          </View>
          {ruler('HEIGHT')}
        </View>
        <Text style={styles.hint}>{snapshot.value('WEIGHT', 'KG') == null ? 'Chưa đo · ' : ''}Thả thước để lưu cân nặng</Text>
        {ruler('WEIGHT')}
      </Reveal>
      {bmi != null ? <View style={styles.bmi}><Text style={styles.note}>BMI</Text><Text testID="body-bmi-value" style={styles.value}>{bmiDisplay}</Text></View> : null}
      {saved ? <Reveal y={4}><Text accessibilityLiveRegion="polite" style={styles.success}>✓ {saved}</Text></Reveal> : null}
      {busy ? <Text accessibilityLiveRegion="polite" style={styles.hint}>Đang ghi số đo…</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {snapshot.queries.some(query => query.isError) ? (
        <Text accessibilityRole="alert" style={styles.hint}>Một số chỉ số chưa tải được. Chạm vào từng vùng để kiểm tra.</Text>
      ) : null}
      {!ownStudent ? (
        <Text style={styles.hint}>Chuyển sang hồ sơ Học viên để xem hoặc ghi chỉ số của bạn.</Text>
      ) : null}

      {editing && active ? <CorrectMeasurementModal key={editing.id} visible measurement={editing}
        isDark={false} timezone={user?.timezone ?? undefined} isSubmitting={busy} onClose={() => setEditing(null)}
        onSubmit={async (id, request) => {
          if (!isLive() || privateGate || sending.current || uncertain) return;
          sending.current = true;
          setBusy(true);
          try {
            await measurementApi.correctMeasurement(id, request, { ...getAuthSessionBinding(), shouldContinue: isLive });
            if (!isOwner()) return;
            setEditing(null);
            setSelected(null);
            setSaved('Đã sửa số đo');
            await Promise.all([client.invalidateQueries({queryKey: snapshot.prefix}),
              client.invalidateQueries({queryKey: ['daily-diary', 'weight-7d', user?.id]})]);
          } finally { sending.current = false; if (isOwner()) setBusy(false); }
        }} /> : null}
      {selected && active && !editing ? (
        <GymStarSheet bottom title={selectedField?.label ?? 'Số đo'} onClose={closeSheet}>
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
          {!confirmingDelete && selectedField ? <View testID="body-journal">
            {journal.isPending ? <ActivityIndicator color={palette.primary} /> : null}
            {entries.length || showAll ? <Text style={styles.journalTitle}>Lịch sử gần đây</Text> : null}
            {showAll && <Pressable accessibilityRole="checkbox" accessibilityState={{checked: showCorrected}}
              style={styles.menu} onPress={() => setShowCorrected(v => !v)}>
              <Text style={styles.actionLabel}>{showCorrected ? '✓ ' : ''}Hiện số đo đã sửa</Text>
            </Pressable>}
            {(showAll ? entries : entries.slice(0, 3)).map(row => {
              const valid = validMetricValue(row, selectedField.unit);
              return <View key={row.id} style={styles.historyRow}>
                <Text style={[styles.note, { flex: 1 }]}>{readingTime(row.measuredAt, user?.timezone)}</Text>
                <Text style={styles.statLabel}>{valid != null ? bodyValueLabel(valid) + ' ' + selectedField.symbol
                  : (row.numericValue ?? '—') + ' ' + (row.unitSymbol ?? row.unitCode)}</Text>
                {valid != null ? <Pressable accessibilityRole="button" disabled={!ready}
                  onPress={() => setEditing(row)} style={styles.action}>
                  <Text style={styles.actionLabel}>Sửa</Text>
                </Pressable> : <Text style={styles.note}>{row.supersededById || row.validationStatus === 'SUPERSEDED' ? 'Đã sửa' : 'Chưa xác nhận'}</Text>}
              </View>;
            })}
            {journal.isError ? <Pressable onPress={() => void (journal.isFetchNextPageError ? journal.fetchNextPage() : journal.refetch())} style={styles.action}>
              <Text style={styles.actionLabel}>Thử tải lại lịch sử</Text></Pressable>
              : !showAll && (entries.length > 3 || journal.hasNextPage || journal.data?.pages.some(page => page?.content.some(row => row.supersededById || row.validationStatus === 'SUPERSEDED'))) ?
              <Pressable onPress={() => setShowAll(true)} style={styles.action}><Text style={styles.actionLabel}>Xem thêm lịch sử</Text></Pressable>
              : journal.hasNextPage ? <Pressable disabled={journal.isFetchingNextPage} onPress={() => void journal.fetchNextPage()} style={styles.action}>
                <Text style={styles.actionLabel}>Xem số đo cũ hơn</Text></Pressable> : null}
          </View> : null}
          {selectedRow ? (
            confirmingDelete ? (
              <View testID="body-delete-confirm" style={styles.deleteConfirmBox}>
                <Text style={styles.deleteConfirmTitle}>
                  {`Xóa số đo ${selectedField?.label ?? ''} (${bodyValueLabel(selectedRowValue)} ${selectedField?.symbol ?? ''})?`}
                </Text>
                <Text style={styles.note}>
                  Các lần đo khác vẫn được giữ lại.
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
              <Pressable accessibilityRole="button" testID="body-delete" disabled={!ready}
                style={styles.action} onPress={() => { setError(''); setConfirmingDelete(true); }}>
                <AppIcon name="trash" size={16} color={palette.dangerText} />
                <Text style={[styles.note, { color: palette.dangerText }]}>Xóa lần đo gần nhất</Text>
              </Pressable>
            )
          ) : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginBottom: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { ...typography.h3, fontSize: 18, fontWeight: '700', color: palette.textPrimary },
  statLabel: { ...typography.label, fontSize: 14, color: '#423A5C' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, minWidth: 44, justifyContent: 'center' },
  actionLabel: { ...typography.label, fontSize: 14, color: palette.primary },
  menu: { flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 4 },
  addLabel: { ...typography.label, color: palette.primary, fontSize: 13, lineHeight: 22 },
  pressed: { backgroundColor: '#EEE9FF', borderRadius: 10, transform: [{scale: 0.96}] },
  detail: { marginHorizontal: -6 },
  historyRow: { flexDirection: 'row', gap: 8, minHeight: 44, alignItems: 'center', borderBottomWidth: 1, borderColor: palette.border },
  journalTitle: { ...typography.label, color: palette.textPrimary, marginVertical: 5 },
  bmi: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  success: { ...typography.label, color: '#12725A', textAlign: 'center', marginTop: 6 },
  errorRow: { marginHorizontal: 8, marginTop: 8, gap: 8 },
  figureRow: { flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 3, paddingLeft: 8 },
  figure: { flex: 1, aspectRatio: 340 / 470, position: 'relative' },
  callout: { position: 'absolute', width: '32%', minHeight: 44, justifyContent: 'center', paddingBottom: 4 },
  calloutName: { ...typography.caption, fontSize: 13, fontWeight: '500', color: '#615B73', marginBottom: 1 },
  note: { ...typography.caption, color: palette.textSecondary },
  value: { ...typography.h3, fontSize: 19, fontWeight: '600', letterSpacing: -0.5, color: '#564C6C' },
  unit: { ...typography.caption, fontSize: 11, color: '#625D76', fontWeight: '400' },
  hint: { ...typography.caption, fontSize: 12, color: '#625D76', textAlign: 'center', marginHorizontal: 10, marginTop: 6 },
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
