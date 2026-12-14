import moment from 'moment-timezone';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import { AppButton } from '@/design-system/components/AppButton';
import { LocalDateTimeInputField } from '@/components/ui/LocalDateTimeInputField';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { inbodyFields, inbodyGroups } from './inbodySchema';
import { InbodyHistoryDraft, savedInbodyData, checkInbodyInput } from './inbodySavedData';
import { useBodySnapshot } from './useBodySnapshot';
import { SavedInbodyExport } from './SavedInbodyExport';

export function InbodyScreen() {
  const { user } = useAuth(); const router = useRouter();
  const snapshot = useBodySnapshot(user?.id ?? '', !!user?.id);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<InbodyHistoryDraft[]>([]);
  const [group, setGroup] = useState('composition');
  const discardGuard = useDraftDiscard(Object.keys(draft).length > 0 || history.length > 0, () => { setDraft({}); setHistory([]); }, `inbody-draft:${user?.id ?? ''}`);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [result, setResult] = useState<ReturnType<typeof checkInbodyInput> | null>(null);
  const check = () => {
    Keyboard.dismiss();
    const next = checkInbodyInput(draft, history);
    if (next.group) setGroup(next.group);
    setResult(next);
  };
  const feedback = (key: string) => result?.key === key ? (
    <View ref={target} collapsable={false}>
      <Text accessibilityRole="alert" style={[styles.note, key ? {color: palette.dangerText} : null]}>{result.message}</Text>
    </View>
  ) : null;
  const target = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useEffect(() => {
    if (!result) return;
    const frame = requestAnimationFrame(() => {
      const container = scroll.current?.getInnerViewRef?.();
      if (container) target.current?.measureLayout(container, (_, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - 80), animated: false });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [result]);
  const report = snapshot.report;
  const saved = savedInbodyData(user?.displayName ?? '', snapshot.rows, report?.isError ? null : report?.data);
  const hasReport = Boolean(report?.data?.id);
  const loading = Boolean(report?.isPending) || (!hasReport && (snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending)));
  const failed = Boolean(report?.isError) || (!hasReport && (snapshot.catalog.isError || snapshot.queries.some(query => query.isError)));
  const values = { ...Object.fromEntries(inbodyFields.map(field => [field.key, saved.values[field.key] == null ? '' : String(saved.values[field.key])])), ...draft };
  const leave = () => { Keyboard.dismiss(); discardGuard.request(() => { if (router.canGoBack()) router.back(); else router.replace('/profile' as never); }); };
  return <SafeAreaView style={styles.root}><View testID="inbody-fixed-header" style={styles.header}><View style={{flexDirection:'row',alignItems:'center',gap:8}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={leave}
      style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
      <AppIcon name="back" color={palette.primary} />
    </Pressable>
    <Text accessibilityRole="header" style={{flex:1,fontSize:20,fontWeight:'700',color:palette.textPrimary}}>Chỉ số InBody</Text>
  </View></View><ScrollView ref={scroll} testID="inbody-screen" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
    {!loading && !failed ? <View style={[styles.card, { backgroundColor: palette.brandSoft }]}>
      <Text style={styles.label}>Số đo đã lưu</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {([['weightKg','Cân nặng','kg'], ['heightCm','Chiều cao','cm'], ['bodyFatPercent','Tỷ lệ mỡ','%'], ['skeletalMuscleKg','Cơ xương','kg']] as const).map(([key,label,unit]) =>
          <View key={key} style={{ flexBasis: '45%', flexGrow: 1 }}>
            <Text style={styles.note}>{label}</Text>
            {saved.values[key] != null ? <Text style={styles.note}>
              {readingTime(saved.sources.find(source => source.label === label)?.measuredAt, user?.timezone)}
            </Text> : null}
            <Text style={styles.heading}>{String(saved.values[key] ?? '—').replace('.', ',')} <Text style={styles.note}>{unit}</Text></Text>
          </View>)}
      </View>
    </View> : null}
    <Text style={styles.note}>PDF chỉ gồm số đo đã xác nhận.</Text>
    {loading ? <Text style={styles.note}>Đang tải số đo đã lưu…</Text> : failed ? <><Text accessibilityRole="alert" style={styles.note}>Chưa tải đủ số đo để xuất PDF.</Text><AppButton label="Thử tải lại" variant="secondary" onPress={() => { void report?.refetch(); void snapshot.catalog.refetch(); snapshot.queries.forEach(query => void query.refetch()); }} /></> : null}
    {inbodyGroups.map(([id, title, description]) => <View key={id} style={styles.card}><Pressable accessibilityRole="button" accessibilityState={{ expanded: group === id }} onPress={() => setGroup(previous => previous === id ? '' : id)} style={styles.group}><Text style={styles.heading}>{title}</Text><Text style={styles.note}>{group === id ? '−' : '+'}</Text></Pressable>{group === id ? <><Text style={styles.note}>{description}</Text><View style={styles.fields}>{inbodyFields.filter(field => field.group === id).map(field => <View key={field.key} style={[styles.field, field.type === 'datetime-local' || field.type === 'select' ? styles.wideField : styles.halfField]}>{field.type !== 'datetime-local' ? <Text style={styles.label}>{field.label}{field.unit ? ` (${field.unit})` : ''}</Text> : null}{field.type === 'select' ? <View style={styles.choices}>{field.options?.map(([value, label]) => <AppButton key={value} label={label} variant={values[field.key] === value ? 'primary' : 'secondary'} onPress={() => { setResult(null); setDraft(previous => ({ ...previous, [field.key]: value })); }} />)}</View> : field.type === 'datetime-local' ? <DraftDateTime label={field.label} value={values[field.key] ?? ''} onChange={value => { setResult(null); setDraft(previous => ({ ...previous, [field.key]: value })); }} /> : <TextInput accessibilityLabel={field.label} keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'} value={field.type === 'number' ? (values[field.key] ?? '').replace('.', ',') : values[field.key] ?? ''} onChangeText={value => { setResult(null); setDraft(previous => ({ ...previous, [field.key]: value })); }} maxLength={field.maxLength ?? 100} placeholder="—" placeholderTextColor={palette.textSecondary} style={styles.input} />}{feedback(field.key)}</View>)}</View></> : null}</View>)}
    <View style={styles.card}><Pressable accessibilityRole="button" accessibilityLabel="Lịch sử thành phần cơ thể" accessibilityState={{ expanded: group === 'history' }} style={styles.group} onPress={() => setGroup(previous => previous === 'history' ? '' : 'history')}><Text style={styles.heading}>Lịch sử thành phần cơ thể</Text><Text style={styles.note}>{group === 'history' ? '−' : '+'}</Text></Pressable>
      {group === 'history' ? <><Text style={styles.note}>Tối đa 8 lần đo. Đây là bản nhập chưa lưu, không đưa vào PDF và không thay lịch sử số đo đã lưu.</Text>
        {history.map((row, index) => <View key={index} style={styles.card}><Text style={styles.label}>Lần đo {index + 1} · Bản nhập chưa lưu</Text>
          <DraftDateTime label={`Lần ${index + 1} · Ngày giờ đo`} value={row.at} onChange={at => { setResult(null); setHistory(previous => previous.map((item, i) => i === index ? { ...item, at } : item)); }} />
          {feedback(index + '-at')}
          {([['weightKg', 'Cân nặng (kg)'], ['smmKg', 'Cơ xương (kg)'], ['pbf', 'Tỷ lệ mỡ (%)']] as const).map(([key, label]) => <View key={key} style={styles.field}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={`Lần ${index + 1} · ${label}`} keyboardType="decimal-pad" style={styles.input} value={row[key]} onChangeText={value => { setResult(null); setHistory(previous => previous.map((item, i) => i === index ? { ...item, [key]: value } : item)); }} />{feedback(index + '-' + key)}</View>)}
          <AppButton label={`Bỏ dòng bản nhập ${index + 1}`} variant="secondary" onPress={() => { setResult(null); setHistory(previous => previous.filter((_, i) => i !== index)); }} />
        </View>)}
        <AppButton label="+ Thêm lần đo vào bản nhập" variant="secondary" disabled={history.length >= 8} onPress={() => { setResult(null); setHistory(previous => previous.length < 8 ? [...previous, { at: '', weightKg: '', smmKg: '', pbf: '' }] : previous); }} />
      </> : null}
    </View>
    <AppButton label="Kiểm tra thông tin" variant="secondary" onPress={check} />
    {feedback('')}
    <AppButton label="Lưu toàn phiếu" disabled onPress={() => undefined} /><AppButton label="Hủy bản nhập" variant="secondary" onPress={leave} />
    <SavedInbodyExport data={saved} loading={loading} failed={failed} />
    <AppButton label="Lịch sử số đo đã lưu" variant="secondary" onPress={() => router.push('/measurements' as never)} />
  </ScrollView><DraftDiscardSheet guard={discardGuard} /></SafeAreaView>;
}

function DraftDateTime({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <View style={styles.field}><LocalDateTimeInputField showPicker label={label} value={value}
    timeAccessibilityLabel={label + ' · Giờ đo'} onChange={onChange} /></View>;
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: palette.canvas }, header: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 4, alignItems: 'flex-start' }, content: { padding: 22, paddingBottom: 40, gap: 16, width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center' }, title: { ...typography.h1, color: palette.textPrimary }, note: { ...typography.bodySmall, color: palette.textSecondary }, heading: { ...typography.h3, flex: 1, color: palette.textPrimary }, card: { padding: 16, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 18, gap: 14 }, group: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }, fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, halfField: { width: '47%', flexGrow: 1 }, wideField: { width: '100%' }, field: { gap: 6 }, label: { ...typography.label, color: palette.textPrimary }, input: { ...typography.body, borderWidth: 1, borderColor: palette.border, borderRadius: 12, minHeight: 48, padding: 12, color: palette.textPrimary, backgroundColor: palette.canvas }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });

function readingTime(value?: string, zone?: string | null) {
  if (!value) return '—';
  const timezone = zone && moment.tz.zone(zone) ? zone : 'Asia/Ho_Chi_Minh';
  const reading = moment.tz(value, moment.ISO_8601, true, timezone);
  if (!reading.isValid()) return '—';
  const date = reading.year() === moment.tz(timezone).year() ? 'DD/MM' : 'DD/MM/YYYY';
  return reading.format(value.includes('T') ? date + ' · HH:mm' : date);
}
