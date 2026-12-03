import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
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
  return <View style={styles.heading}><Text style={styles.title}>Chỉ số cơ thể</Text><Pressable accessibilityRole="button" accessibilityLabel="InBody" accessibilityHint="Chạm để nhập chỉ số. Giữ để mở xác nhận xuất PDF từ số đo đã lưu." disabled={!enabled || busy} onPressIn={() => { held.current = false; }} delayLongPress={400} onLongPress={() => { held.current = true; if (!disabled) request(); }} onPress={() => { if (!held.current) onOpen?.(); }} style={styles.inbody}><Text style={styles.inbodyLabel}>InBody</Text></Pressable></View>;
}

export function BodyMap() {
  const { user, activeCapability } = useAuth();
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
  const sending = useRef(false);
  const acquire = shell?.acquireSwipeLock; const release = shell?.releaseSwipeLock;
  const lock = useCallback((locked: boolean) => { if (locked) acquire?.('body-ruler'); else release?.('body-ruler'); }, [acquire, release]);
  useEffect(() => { if (!selected || !active) return; acquire?.('body-manual'); return () => release?.('body-manual'); }, [selected, active, acquire, release]);
  useEffect(() => () => { release?.('body-ruler'); }, [release]);
  const open = (code: string) => { if (!isLive() || sending.current) return; const field = bodyMetrics.find(item => item.code === code); setSelected(code); setInput(field ? String(snapshot.value(code, field.unit) ?? '') : ''); setError(''); };
  const save = async (code: string, value: number) => {
    if (!isLive() || sending.current || uncertain) return;
    const field = bodyMetrics.find(item => item.code === code);
    const metric = snapshot.definitions.find(item => item.code === code);
    if (!field || !metric || metric.defaultUnitCode !== field.unit || parseBodyMetric(String(value), metric) === null) { setError('Chỉ số hoặc đơn vị chưa được hỗ trợ.'); return; }
    sending.current = true; setBusy(true); setError('');
    const binding = getAuthSessionBinding();
    try {
      await measurementApi.recordMeasurement({ metricCode: code, numericValue: value, unitCode: field.unit, measuredAt: new Date().toISOString(), methodCode: code === 'WEIGHT' ? 'USER_SCALE' : 'TAPE_MEASURE' }, { ...binding, shouldContinue: isLive });
      if (!isOwner()) return;
      setSelected(null);
      await client.invalidateQueries({ queryKey: snapshot.prefix });
      if (!isOwner()) return;
      await client.invalidateQueries({ queryKey: ['daily-diary', 'weight-7d', user?.id] });
    } catch (failure) {
      if (!isOwner()) return;
      const definitive = failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408, 429].includes(failure.status);
      setUncertain(!definitive);
      setError(definitive ? 'Không lưu được số đo. Giá trị đã lưu được giữ nguyên.' : 'Chưa xác định được kết quả lưu. Kiểm tra lịch sử trước khi ghi thêm để tránh trùng số đo.');
    } finally { sending.current = false; if (isOwner()) setBusy(false); }
  };
  const selectedField = bodyMetrics.find(item => item.code === selected);
  const selectedDefinition = snapshot.definitions.find(item => item.code === selected);
  const selectedQuery = snapshot.queries[snapshot.definitions.findIndex(item => item.code === selected)];
  const ready = active && !snapshot.catalog.isPending && !snapshot.catalog.isError && !busy && !uncertain;
  const ruler = (code: 'WEIGHT' | 'HEIGHT') => { const field = bodyMetrics.find(item => item.code === code)!; const metric = snapshot.definitions.find(item => item.code === code); const reading = snapshot.queries[snapshot.definitions.findIndex(item => item.code === code)]; return <MetricRuler label={field.label} value={snapshot.value(code, field.unit)} min={metric?.validMin ?? (code === 'WEIGHT' ? 20 : 50)} max={metric?.validMax ?? (code === 'WEIGHT' ? 500 : 260)} vertical={code === 'HEIGHT'} disabled={!ready || !metric || !reading || reading.isPending || reading.isError || metric.defaultUnitCode !== field.unit} isCurrent={isLive} onPreviewLock={lock} onManual={() => open(code)} onCommit={value => void save(code, value)} />; };
  return <View testID="gymstar-body-map" style={styles.root}><SavedInbodyExport data={savedInbodyData(user?.displayName ?? '', snapshot.rows)} enabled={active} isCurrent={isLive} loading={snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending)} failed={snapshot.catalog.isError || snapshot.queries.some(query => query.isError)} trigger={InbodyHeader} onOpen={() => { if (isLive()) router.push('/inbody' as never); }} />
    {ownStudent && snapshot.catalog.isPending ? <ActivityIndicator accessibilityLabel="Đang tải chỉ số" color={palette.primary} /> : ownStudent && snapshot.catalog.isError ? <><Text accessibilityRole="alert" style={styles.note}>Không tải được danh mục chỉ số.</Text><AppButton label="Thử lại chỉ số" variant="secondary" onPress={() => void snapshot.catalog.refetch()} /></> : null}
    <View style={styles.figureRow}><View style={styles.figure}><BodyFigure onSelect={open} />{bodyMetrics.slice(0, 7).map(field => <Pressable key={field.code} accessibilityRole="button" accessibilityState={{ disabled: !active }} disabled={!active} accessibilityLabel={`${field.label}: ${bodyValueLabel(snapshot.value(field.code, field.unit))} ${field.symbol}. Nhập số đo.`} onLongPress={() => open(field.code)} onPress={() => open(field.code)} style={[styles.callout, { top: `${field.top}%`, ...(field.side === 'left' ? { left: 0 } : { right: 0, alignItems: 'flex-end' }) }]}><Text style={styles.note}>{field.label}</Text><Text style={styles.value}>{bodyValueLabel(snapshot.value(field.code, field.unit))}<Text style={styles.unit}> {field.symbol}</Text></Text></Pressable>)}</View>{ruler('HEIGHT')}</View>
    {ruler('WEIGHT')}
    {busy ? <Text accessibilityLiveRegion="polite" style={styles.note}>Đang ghi số đo…</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {snapshot.queries.some(query => query.isError) ? <Text accessibilityRole="alert" style={styles.note}>Một số chỉ số chưa tải được. Mở lịch sử để kiểm tra.</Text> : null}
    <Text style={styles.note}>Trượt rồi thả để ghi số đo tại thời điểm lưu · Giữ để nhập chính xác. Dấu gạch là chưa có số đo hợp lệ.</Text>
    {!ownStudent ? <Text style={styles.note}>Chuyển sang hồ sơ Học viên để xem hoặc ghi chỉ số của bạn.</Text> : null}
    <AppButton label="Lịch sử số đo" disabled={!ownStudent} variant="secondary" onPress={() => router.push('/measurements' as never)} />
    <AppButton label="Chỉ số chuyên sâu & PDF" disabled={!ownStudent} variant="secondary" onPress={() => router.push('/inbody' as never)} />
    {selected && active ? <GymStarSheet title={selectedField?.label ?? 'Chỉ số cơ thể'} onClose={() => { if (!sending.current) setSelected(null); }}>
      {!selectedDefinition || selectedDefinition.defaultUnitCode !== selectedField?.unit ? <Text style={styles.note}>Chỉ số này chưa được hỗ trợ. Các số đo hiện có được giữ nguyên.</Text> : <><Text style={styles.note}>Ghi số đo mới ({selectedField?.symbol}) · {selected === 'WEIGHT' ? 'Cân cá nhân' : 'Đo thủ công bằng thước'}. Lịch sử được giữ nguyên.</Text><TextInput accessibilityLabel={`Nhập ${selectedField?.label}`} value={input} onChangeText={setInput} keyboardType="decimal-pad" editable={!busy && !uncertain} style={styles.input} /><AppButton label="Lưu số đo" loading={busy} disabled={uncertain || !selectedQuery || selectedQuery.isPending || selectedQuery.isError} onPress={() => { const value = parseBodyMetric(input, selectedDefinition); if (value === null) setError('Nhập số trong khoảng hợp lệ của chỉ số. Để trống không xóa dữ liệu.'); else void save(selected, value); }} />{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Text style={styles.note}>Đã lưu gần nhất: {formatInstantVietnam(snapshot.rows[selected]?.measuredAt) ?? '—'} · {snapshot.rows[selected]?.sourceName || 'Chưa rõ nguồn'}</Text></>}
      <AppButton label="Xóa số đo hiện tại" variant="secondary" disabled onPress={() => undefined} /><Text style={styles.note}>Chưa hỗ trợ xóa số đo tại đây. Có thể sửa bản ghi trong lịch sử; số đo cũ vẫn được lưu.</Text>
      <AppButton label="Hủy" variant="secondary" disabled={busy} onPress={() => setSelected(null)} />
    </GymStarSheet> : null}
  </View>;
}
const styles = StyleSheet.create({ root: { gap: 12, marginTop: 12 }, heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, title: { ...typography.h3, color: palette.textPrimary }, inbody: { minHeight: 44, minWidth: 64, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: palette.border, borderRadius: 10, backgroundColor: palette.brandSoft }, inbodyLabel: { ...typography.label, color: palette.primary }, figureRow: { flexDirection: 'row', gap: 4, alignItems: 'center' }, figure: { flex: 1, aspectRatio: 340 / 470, position: 'relative' }, callout: { position: 'absolute', width: '32%', minHeight: 44, justifyContent: 'center' }, note: { ...typography.caption, color: palette.textSecondary }, value: { ...typography.h3, fontSize: 19, color: palette.textPrimary }, unit: { ...typography.caption, color: palette.textSecondary }, input: { ...typography.body, borderWidth: 1, borderColor: palette.border, padding: 12, borderRadius: 12, minHeight: 48, color: palette.textPrimary }, error: { ...typography.bodySmall, color: palette.dangerText } });
