import { SafeAreaView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { readingTime } from './readingTime';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useState } from 'react';
import { Keyboard, StyleSheet } from 'react-native';

import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import { AppButton } from '@/design-system/components/AppButton';
import { LocalDateTimeInputField } from '@/components/ui/LocalDateTimeInputField';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { InbodyRating } from './InbodyRating';
import { InbodyRegions } from './InbodyRegions';
import { inbodyGroups } from './inbodySchema';
import { hasExportableMeasurement, InbodyHistoryDraft, savedInbodyData, checkInbodyInput, reportFields } from './inbodySavedData';
import { useBodySnapshot } from './useBodySnapshot';
import { SavedInbodyExport } from './SavedInbodyExport';

import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { createCommandKey } from '@/services/coachingApi';
import { saveInbodyReport, type SaveInbodyReport } from '@/services/inbodyReportApi';
import { ApiError } from '@/types/auth';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';

type Form = {
  version: number;
  fields: Record<string, string>;
  history: InbodyHistoryDraft[];
};

export function InbodyScreen() {
  const { user, privateGate } = useAuth();
  const router = useRouter();
  const snapshot = useBodySnapshot(user?.id ?? '', !!user?.id);
  const report = snapshot.report;
  const live = useDiaryScope('inbody-save:' + user?.id, !!user?.id && !privateGate);
  const [draft, setDraft] = useState<Form | null>(null);
  const [group, setGroup] = useState('composition');
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<ReturnType<typeof checkInbodyInput>>(null);
  const lock = React.useRef(false);
  const pending = React.useRef<SaveInbodyReport | null>(null);
  const dirty = draft !== null;
  const base: Form = {
    version: report?.data?.version ?? 0,
    fields: report?.data?.fields ?? {},
    history: (report?.data?.history ?? []).map(row => ({
      at: row.at,
      weightKg: row.weightKg ?? '',
      smmKg: row.smmKg ?? '',
      pbf: row.pbf ?? '',
    })),
  };
  // Pin the complete version on first edit. Separate body readings are not part of a new report.
  const { fields: values, history } = draft ?? base;
  const blocked = busy || !!privateGate || !!report?.isPending || !!report?.isError;
  const edit = (change: (previous: Form) => Form) => {
    if (blocked || lock.current || !live()) return;
    setNotice('');
    setResult(null);
    setDraft(previous => change(previous ?? base));
  };
  const updateFields = (changes: Record<string, string>) =>
    edit(previous => ({
      ...previous,
      fields: { ...previous.fields, ...changes },
    }));
  const setField = (key: string, value: string) => updateFields({ [key]: value });
  const setHistory = (change: (rows: InbodyHistoryDraft[]) => InbodyHistoryDraft[]) =>
    edit(previous => ({ ...previous, history: change(previous.history) }));
  const reset = () => {
    pending.current = null;
    setDraft(null);
    setResult(null);
    setNotice('');
    setCancelOpen(false);
  };
  const discardGuard = useDraftDiscard(dirty, reset, `inbody-draft:${user?.id ?? ''}`, busy);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const save = async () => {
    if (!draft || blocked || lock.current || !live()) return;
    Keyboard.dismiss();
    const issue = checkInbodyInput(values, history);
    if (issue) {
      if (issue.group) setGroup(issue.group);
      setResult(issue);
      return;
    }
    const fields = Object.fromEntries(
      Object.entries(values)
        .filter(([, value]) => value.trim())
        .map(([key, value]) => [key, value.trim()]),
    );
    const rows = history.filter(row => Object.values(row).some(value => value.trim()));
    const last = pending.current;
    const same =
      last &&
      last.expectedVersion === draft.version &&
      JSON.stringify(last.fields) === JSON.stringify(fields) &&
      JSON.stringify(last.history) === JSON.stringify(rows);
    const command = same
      ? last
      : {
          expectedVersion: draft.version,
          commandKey: createCommandKey(),
          fields,
          history: rows,
        };
    pending.current = command;
    lock.current = true;
    setBusy(true);
    setResult(null);
    try {
      const receipt = await saveInbodyReport(command, live);
      if (!live()) return;
      if (!receipt?.id || receipt.version !== command.expectedVersion + 1) throw new Error('Missing receipt');
      await snapshot.applySavedReport(receipt);
      if (!live()) return;
      reset();
      setNotice('Đã lưu phiếu InBody');
      scroll.current?.scrollTo({ y: 0, animated: false });
    } catch (error) {
      if (!live()) return;
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 409) void report?.refetch();
      const message =
        status === 409
          ? 'Phiếu đã thay đổi. Hủy bản nhập để xem phiên bản mới nhất.'
          : status === 400
            ? 'Có giá trị chưa hợp lệ. Kiểm tra lại số liệu trên phiếu.'
            : status === 403
              ? 'Tài khoản chưa được phép lưu phiếu.'
              : 'Chưa xác nhận được kết quả. Bấm Lưu để thử lại.';
      setResult({ group: '', key: '', message });
    } finally {
      lock.current = false;
      if (live()) setBusy(false);
    }
  };
  const feedback = (key: string) =>
    result?.key === key ? (
      <View ref={target} collapsable={false}>
        <Text accessibilityRole="alert" style={[styles.note, key ? { color: palette.dangerText } : null]}>
          {result.message}
        </Text>
      </View>
    ) : null;
  const target = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useEffect(() => {
    if (!result?.key) return;
    const frame = requestAnimationFrame(() => {
      const container = scroll.current?.getInnerViewRef?.();
      if (container)
        target.current?.measureLayout(container, (_, y) => {
          scroll.current?.scrollTo({ y: Math.max(0, y - 80), animated: false });
        });
    });
    return () => cancelAnimationFrame(frame);
  }, [result]);
  const saved = savedInbodyData(user?.displayName ?? '', snapshot.rows, report?.isError ? null : report?.data);
  const hasReport = Boolean(report?.data?.id);
  const loading =
    Boolean(report?.isPending) ||
    (!hasReport && (snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending)));
  const failed =
    Boolean(report?.isError) ||
    (!hasReport && (snapshot.catalog.isError || snapshot.queries.some(query => query.isError)));
  const leave = () => {
    Keyboard.dismiss();
    discardGuard.request(() => {
      if (router.canGoBack()) router.back();
      else router.replace('/profile' as never);
    });
  };
  return (
    <SafeAreaView style={styles.root}>
      <View testID="inbody-fixed-header" style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            disabled={busy}
            onPress={leave}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <AppIcon name="back" color={palette.primary} />
          </Pressable>
          <Text
            accessibilityRole="header"
            style={{ flex: 1, fontSize: 20, fontWeight: '700', color: palette.textPrimary }}
          >
            Chỉ số InBody
          </Text>
          <SavedInbodyExport data={saved} loading={loading || busy} failed={failed} dirty={dirty} />
        </View>
      </View>
      <ScrollView
        ref={scroll}
        testID="inbody-screen"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {!loading && !failed && !hasExportableMeasurement(saved) && (
          <Text style={styles.note}>Lưu ít nhất một chỉ số để xuất PDF.</Text>
        )}
        {notice ? (
          <Text accessibilityLiveRegion="polite" style={styles.success}>
            {notice}
          </Text>
        ) : null}
        {!loading && !failed && saved.sources.length > 0 ? (
          <View style={[styles.card, { backgroundColor: palette.brandSoft }]}>
            <Text style={styles.label}>{hasReport ? 'Phiếu đã lưu' : 'Số đo đã lưu'}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {(
                [
                  ['weightKg', 'Cân nặng', 'kg'],
                  ['heightCm', 'Chiều cao', 'cm'],
                  ['bodyFatPercent', 'Tỷ lệ mỡ', '%'],
                  ['skeletalMuscleKg', 'Cơ xương', 'kg'],
                ] as const
              ).map(([key, label, unit]) => (
                <View key={key} style={{ flexBasis: '45%', flexGrow: 1 }}>
                  <Text style={styles.note}>{label}</Text>
                  {saved.values[key] != null ? (
                    <Text style={styles.note}>
                      {readingTime(
                        hasReport
                          ? report.data?.fields.measuredAt
                          : saved.sources.find(source => source.label === label)?.measuredAt,
                        user?.timezone,
                      )}
                    </Text>
                  ) : null}
                  <Text style={styles.heading}>
                    {String(saved.values[key] ?? '—').replace('.', ',')} <Text style={styles.note}>{unit}</Text>
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {loading ? (
          <Text style={styles.note}>Đang tải số đo đã lưu…</Text>
        ) : failed ? (
          <>
            <Text accessibilityRole="alert" style={styles.note}>
              Chưa tải được dữ liệu InBody.
            </Text>
            <AppButton
              label="Thử tải lại"
              variant="secondary"
              onPress={() => {
                void report?.refetch();
                void snapshot.catalog.refetch();
                snapshot.queries.forEach(query => void query.refetch());
              }}
            />
          </>
        ) : null}
        <View pointerEvents={blocked ? 'none' : 'auto'} style={{ gap: 16 }}>
          {inbodyGroups.map(([id, title, description]) => (
            <View key={id} style={styles.card}>
              <Pressable
                accessibilityRole="button"
                testID={`inbody-group-${id}`}
                accessibilityState={{ expanded: group === id }}
                onPress={() => setGroup(previous => (previous === id ? '' : id))}
                style={styles.group}
              >
                {id === 'lean' || id === 'fat' ? (
                  <View style={styles.regionMark}><AppIcon name="measurement" size={19} color={palette.primary} /></View>
                ) : null}
                <Text style={styles.heading}>{title}</Text>
                <AppIcon name={group === id ? 'up' : 'down'} color={palette.primary} size={18} />
              </Pressable>
              {group === id ? (
                <>
                  <Text style={styles.note}>
                    {description}
                    {id === 'lean' || id === 'fat' ? ' Nhập số kg để hiện phần đánh giá.' : null}
                  </Text>
                  {id === 'lean' || id === 'fat' ? (
                    <InbodyRegions group={id} values={values} update={updateFields} feedback={feedback} />
                  ) : (
                    <View style={styles.fields}>
                      {reportFields
                        .filter(field => field.group === id)
                        .map(field => (
                          <View
                            key={field.key}
                            style={[
                              styles.field,
                              field.type === 'datetime-local' || field.type === 'select'
                                ? styles.wideField
                                : styles.halfField,
                            ]}
                          >
                            {field.type !== 'datetime-local' ? (
                              <Text style={styles.label}>
                                {field.label}
                                {field.unit ? ` (${field.unit})` : ''}
                              </Text>
                            ) : null}
                            {field.type === 'select' ? (
                              <InbodyRating
                                options={field.options ?? []}
                                stateKey={field.key}
                                label={field.label}
                                value={values[field.key] ?? ''}
                                onChange={value => setField(field.key, value)}
                              />
                            ) : field.type === 'datetime-local' ? (
                              <DraftDateTime
                                label={field.label}
                                value={values[field.key] ?? ''}
                                onChange={value => {
                                  setField(field.key, value);
                                }}
                              />
                            ) : (
                              <TextInput
                                editable={!blocked}
                                accessibilityLabel={field.label}
                                keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'}
                                value={
                                  field.type === 'number'
                                    ? (values[field.key] ?? '').replace('.', ',')
                                    : (values[field.key] ?? '')
                                }
                                onChangeText={value => {
                                  setField(field.key, value);
                                }}
                                maxLength={field.maxLength ?? 100}
                                placeholder="—"
                                placeholderTextColor={palette.textSecondary}
                                style={styles.input}
                              />
                            )}
                            {feedback(field.key)}
                          </View>
                        ))}
                    </View>
                  )}
                </>
              ) : null}
            </View>
          ))}
          <View style={styles.card}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lịch sử thành phần cơ thể"
              accessibilityState={{ expanded: group === 'history' }}
              style={styles.group}
              onPress={() => setGroup(previous => (previous === 'history' ? '' : 'history'))}
            >
              <Text style={styles.heading}>Lịch sử thành phần cơ thể</Text>
              <AppIcon name={group === 'history' ? 'up' : 'down'} color={palette.primary} size={18} />
            </Pressable>
            {group === 'history' ? (
              <>
                <Text style={styles.note}>Tối đa 8 lần đo trên phiếu này.</Text>
                {history.map((row, index) => (
                  <View key={index} style={styles.card}>
                    <Text style={styles.label}>Lần đo {index + 1}</Text>
                    <DraftDateTime
                      label={`Lần ${index + 1} · Ngày giờ đo`}
                      value={row.at}
                      onChange={at => {
                        setHistory(previous => previous.map((item, i) => (i === index ? { ...item, at } : item)));
                      }}
                    />
                    {feedback(index + '-at')}
                    {(
                      [
                        ['weightKg', 'Cân nặng (kg)'],
                        ['smmKg', 'Cơ xương (kg)'],
                        ['pbf', 'Tỷ lệ mỡ (%)'],
                      ] as const
                    ).map(([key, label]) => (
                      <View key={key} style={styles.field}>
                        <Text style={styles.label}>{label}</Text>
                        <TextInput
                          editable={!blocked}
                          accessibilityLabel={`Lần ${index + 1} · ${label}`}
                          keyboardType="decimal-pad"
                          style={styles.input}
                          value={row[key]}
                          onChangeText={value => {
                            setHistory(previous =>
                              previous.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
                            );
                          }}
                        />
                        {feedback(index + '-' + key)}
                      </View>
                    ))}
                    <AppButton
                      label={`Bỏ dòng bản nhập ${index + 1}`}
                      variant="secondary"
                      onPress={() => {
                        setHistory(previous => previous.filter((_, i) => i !== index));
                      }}
                    />
                  </View>
                ))}
                <AppButton
                  label="+ Thêm lần đo vào bản nhập"
                  variant="secondary"
                  disabled={history.length >= 8}
                  onPress={() => {
                    setHistory(previous =>
                      previous.length < 8 ? [...previous, { at: '', weightKg: '', smmKg: '', pbf: '' }] : previous,
                    );
                  }}
                />
              </>
            ) : null}
          </View>
        </View>
      </ScrollView>
      {dirty ? (
        <View style={styles.footer}>
          {result && !result.key ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {result.message}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <AppButton
              testID="inbody-cancel"
              label="Hủy"
              variant="secondary"
              style={{ flex: 1 }}
              disabled={busy}
              onPress={() => {
                Keyboard.dismiss();
                setCancelOpen(true);
              }}
            />
            <AppButton
              testID="inbody-save"
              label="Lưu"
              style={{ flex: 2 }}
              loading={busy}
              disabled={blocked}
              onPress={save}
            />
          </View>
        </View>
      ) : null}
      {cancelOpen && (
        <GymStarSheet title="Bỏ thay đổi trên phiếu?" onClose={() => setCancelOpen(false)}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <AppButton
              label="Tiếp tục nhập"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => setCancelOpen(false)}
            />
            <AppButton testID="inbody-discard" label="Bỏ thay đổi" style={{ flex: 1 }} onPress={reset} />
          </View>
        </GymStarSheet>
      )}
      <DraftDiscardSheet guard={discardGuard} />
    </SafeAreaView>
  );
}

function DraftDateTime({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <LocalDateTimeInputField
        showPicker
        label={label}
        value={value}
        timeAccessibilityLabel={label + ' · Giờ đo'}
        onChange={onChange}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  footer: {
    width: '100%',
    maxWidth: layout.prototypeContentMaxWidth,
    alignSelf: 'center',
    padding: 14,
    gap: 8,
    backgroundColor: palette.surface,
    borderTopWidth: 1,
    borderColor: palette.border,
  },
  error: { ...typography.bodySmall, color: palette.dangerText },
  success: { ...typography.label, color: '#14765D' },
  root: { flex: 1, backgroundColor: palette.canvas },
  header: {
    width: '100%',
    maxWidth: layout.prototypeContentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 4,
    alignItems: 'flex-start',
  },
  content: {
    padding: 22,
    paddingBottom: 40,
    gap: 16,
    width: '100%',
    maxWidth: layout.prototypeContentMaxWidth,
    alignSelf: 'center',
  },
  title: { ...typography.h1, color: palette.textPrimary },
  note: { ...typography.bodySmall, color: palette.textSecondary },
  heading: { ...typography.h3, flex: 1, color: palette.textPrimary },
  card: {
    padding: 16,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    gap: 14,
  },
  regionMark: { width: 34, height: 34, borderRadius: 12, backgroundColor: palette.brandSoft,
    alignItems: 'center', justifyContent: 'center' },
  group: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  halfField: { width: '47%', flexGrow: 1 },
  wideField: { width: '100%' },
  field: { gap: 6 },
  label: { ...typography.label, color: palette.textPrimary },
  input: {
    ...typography.body,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    minHeight: 48,
    padding: 12,
    color: palette.textPrimary,
    backgroundColor: palette.canvas,
  },
});
