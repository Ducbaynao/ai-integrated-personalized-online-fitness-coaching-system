import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { inbodyFields, inbodyGroups } from './inbodySchema';
import { savedInbodyData, validateInbodyDraft } from './inbodySavedData';
import { useBodySnapshot } from './useBodySnapshot';
import { exportInbodyPdf } from './exportInbodyPdf';

export function InbodyScreen() {
  const { user } = useAuth(); const router = useRouter();
  const isLive = useDiaryScope(`inbody:${user?.id ?? ''}`);
  const snapshot = useBodySnapshot(user?.id ?? '', !!user?.id);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [group, setGroup] = useState('composition');
  const discardGuard = useDraftDiscard(Object.keys(draft).length > 0, () => setDraft({}), `inbody-draft:${user?.id ?? ''}`);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false); const exporting = useRef(false);
  const [exportIntent, setExportIntent] = useState<{ data: ReturnType<typeof savedInbodyData> } | null>(null);
  const currentExport = useRef<typeof exportIntent>(null);
  const saved = savedInbodyData(user?.displayName ?? '', snapshot.rows);
  const loading = snapshot.catalog.isPending || snapshot.queries.some(query => query.isPending);
  const failed = snapshot.catalog.isError || snapshot.queries.some(query => query.isError);
  const values = { ...Object.fromEntries(inbodyFields.map(field => [field.key, saved.values[field.key] == null ? '' : String(saved.values[field.key])])), ...draft };
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/profile' as never); };
  const cancelExport = () => {
    if (exporting.current) return;
    currentExport.current = null; setExportIntent(null);
  };
  const requestExport = () => {
    if (!isLive() || exporting.current || loading || failed || !saved.sources.length) return;
    const intent = { data: saved };
    currentExport.current = intent; setExportIntent(intent); setNotice('');
  };
  const exportSaved = async () => {
    if (!isLive() || exporting.current || !exportIntent || currentExport.current !== exportIntent) return;
    exporting.current = true; setBusy(true); setNotice('');
    try {
      const result = await exportInbodyPdf(exportIntent.data, isLive);
      if (!isLive()) return;
      setNotice(result === 'unsupported' ? 'Thiết bị hiện chưa hỗ trợ chia sẻ PDF.' : result === 'exported' ? 'Đã mở thao tác xuất PDF từ số đo đã lưu.' : 'Đã hủy xuất PDF.');
      if (result !== 'unsupported') { currentExport.current = null; setExportIntent(null); }
    }
    catch { if (isLive()) setNotice('Chưa xuất được PDF. Kiểm tra kết nối và thử lại.'); }
    finally { exporting.current = false; if (isLive()) setBusy(false); }
  };
  return <SafeAreaView style={styles.root}><ScrollView testID="inbody-screen" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets><AppButton label="Quay lại" variant="ghost" onPress={leave} /><Text accessibilityRole="header" style={styles.title}>Chỉ số chuyên sâu</Text><Text style={styles.note}>Phiếu InBody · 92 trường theo mẫu</Text>
    <Text style={styles.note}>Bản nhập chưa lưu. Lưu cả phiếu sẽ được hỗ trợ sau. PDF chỉ dùng số đo đã lưu; nội dung đang nhập không đưa vào PDF.</Text>
    {loading ? <Text style={styles.note}>Đang tải số đo đã lưu…</Text> : failed ? <><Text accessibilityRole="alert" style={styles.note}>Chưa tải đủ số đo để xuất PDF.</Text><AppButton label="Thử tải lại" variant="secondary" onPress={() => { void snapshot.catalog.refetch(); snapshot.queries.forEach(query => void query.refetch()); }} /></> : null}
    {inbodyGroups.map(([id, title, description], index) => <View key={id} style={styles.card}><Pressable accessibilityRole="button" accessibilityState={{ expanded: group === id }} onPress={() => setGroup(previous => previous === id ? '' : id)} style={styles.group}><Text style={styles.heading}>{String(index + 1).padStart(2, '0')} · {title}</Text><Text style={styles.note}>{group === id ? '−' : '+'}</Text></Pressable>{group === id ? <><Text style={styles.note}>{description}</Text>{inbodyFields.filter(field => field.group === id).map(field => <View key={field.key} style={styles.field}><Text style={styles.label}>{field.label}{field.unit ? ` (${field.unit})` : ''}</Text>{field.type === 'select' ? <View style={styles.choices}>{field.options?.map(([value, label]) => <AppButton key={value} label={label} variant={values[field.key] === value ? 'primary' : 'secondary'} onPress={() => setDraft(previous => ({ ...previous, [field.key]: value }))} />)}</View> : <TextInput accessibilityLabel={field.label} keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'} value={values[field.key] ?? ''} onChangeText={value => setDraft(previous => ({ ...previous, [field.key]: value }))} maxLength={field.maxLength ?? 100} placeholder={field.type === 'datetime-local' ? 'YYYY-MM-DDTHH:mm' : 'Chưa có dữ liệu'} placeholderTextColor={palette.textSecondary} style={styles.input} />}</View>)}</> : null}</View>)}
    <AppButton label="Kiểm tra thông tin" variant="secondary" onPress={() => setNotice(validateInbodyDraft(values) ?? 'Thông tin nhập hợp lệ. Chưa hỗ trợ lưu toàn phiếu.')} />
    <AppButton label="Lưu toàn phiếu" disabled onPress={() => undefined} /><AppButton label="Hủy bản nhập" variant="secondary" onPress={leave} />
    <AppButton label="Xuất PDF từ số đo đã lưu" loading={busy} disabled={loading || failed || !saved.sources.length} onPress={requestExport} />
    {!loading && !failed && !saved.sources.length ? <Text style={styles.note}>Chưa có số đo đã lưu phù hợp để xuất PDF.</Text> : null}
    <AppButton label="Lịch sử số đo đã lưu" variant="secondary" onPress={() => router.push('/measurements' as never)} />
    {notice ? <Text accessibilityRole="alert" style={styles.note}>{notice}</Text> : null}
  </ScrollView>{exportIntent ? <GymStarSheet title="Xuất phiếu InBody?" onClose={cancelExport}>
    <Text style={styles.note}>Tạo phiếu PDF từ các chỉ số đã lưu của bạn? Bản nhập chưa lưu không được đưa vào phiếu. Các chỉ số thiếu giữ dấu gạch; nguồn và thời điểm từng số đo được ghi trên phiếu.</Text>
    {notice ? <Text accessibilityRole="alert" style={styles.note}>{notice}</Text> : null}
    <AppButton label="Hủy" variant="secondary" disabled={busy} onPress={cancelExport} />
    <AppButton label={notice ? 'Thử xuất lại' : 'Xác nhận xuất PDF'} loading={busy} onPress={() => void exportSaved()} />
  </GymStarSheet> : null}<DraftDiscardSheet guard={discardGuard} /></SafeAreaView>;
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: palette.canvas }, content: { padding: 22, paddingBottom: 40, gap: 16, width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center' }, title: { ...typography.h1, color: palette.textPrimary }, note: { ...typography.bodySmall, color: palette.textSecondary }, heading: { ...typography.h3, flex: 1, color: palette.textPrimary }, card: { padding: 16, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 18, gap: 14 }, group: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }, field: { gap: 6 }, label: { ...typography.label, color: palette.textPrimary }, input: { ...typography.body, borderWidth: 1, borderColor: palette.border, borderRadius: 12, minHeight: 48, padding: 12, color: palette.textPrimary, backgroundColor: palette.canvas }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
