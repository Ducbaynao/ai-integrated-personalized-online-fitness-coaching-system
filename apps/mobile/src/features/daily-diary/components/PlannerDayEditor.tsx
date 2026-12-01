import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { ExercisePicker } from '@/features/exercise/ExercisePicker';
import { ExerciseSummary } from '@/types/exercise';
import { PlannerDayDraft, validatePlannerDay } from '../plannerDraft';
import { GymStarSheet } from './GymStarSheet';

export function PlannerField({ label, value, onChange, numeric = false, multiline = false }: { label: string; value: string; onChange: (value: string) => void; numeric?: boolean; multiline?: boolean }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} style={[styles.input, multiline && { minHeight: 76 }]} value={value} onChangeText={onChange} keyboardType={numeric ? 'decimal-pad' : 'default'} multiline={multiline} maxLength={multiline ? 1000 : 160} placeholder="Chưa nhập" placeholderTextColor={palette.textSecondary} /></View>;
}
export function PlannerDayEditor({ date, draft, onChange, onClose, onLibrary, onManage }: {
  date: string; draft: PlannerDayDraft; onChange: (draft: PlannerDayDraft) => void; onClose: () => void; onLibrary: () => void; onManage: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<ExerciseSummary | null>(null);
  const [checking, setChecking] = useState(false);
  const [discard, setDiscard] = useState(false);
  const updateExercise = (index: number, patch: Partial<PlannerDayDraft['exercises'][number]>) => onChange({ ...draft, exercises: draft.exercises.map((row, i) => i === index ? { ...row, ...patch } : row) });
  if (picking) return <GymStarSheet title="Chọn bài tập" onClose={() => setPicking(false)}><ExercisePicker selectedExercise={selected} onSelectionChange={setSelected} onCancel={() => setPicking(false)} onConfirm={exercise => { onChange({ ...draft, exercises: [...draft.exercises, { id: exercise.id, name: exercise.name, sets: '', kind: 'reps', count: '', load: '' }] }); setSelected(null); setPicking(false); }} /></GymStarSheet>;
  return <GymStarSheet title={`Kế hoạch ${date.split('-').reverse().join('/')}`} onClose={onClose}>
    <View style={styles.form} testID="planner-day-editor">
      <Text style={styles.note}>Bản soạn tạm · Chưa lưu vào lịch</Text>
      <PlannerField label="Tên kế hoạch" value={draft.title} onChange={title => onChange({ ...draft, title })} />
      <View style={styles.heading}><Text style={styles.title}>Tập luyện</Text><AppButton label="+ Thêm bài" variant="secondary" onPress={() => setPicking(true)} /></View>
      <PlannerField label="Giờ tập (HH:mm)" value={draft.workoutTime} onChange={workoutTime => onChange({ ...draft, workoutTime })} />
      {!draft.exercises.length ? <Text style={styles.note}>Chưa có bài tập. Chọn từ danh mục để bắt đầu.</Text> : null}
      {draft.exercises.map((row, index) => <View key={`${row.id}-${index}`} style={styles.card}>
        <View style={styles.heading}><Text style={[styles.title, { flex: 1 }]}>{row.name}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Bỏ ${row.name} khỏi bản soạn`} style={styles.close} onPress={() => onChange({ ...draft, exercises: draft.exercises.filter((_, i) => i !== index) })}><Text style={styles.remove}>×</Text></Pressable></View>
        <View style={styles.row}><AppButton label="Số lần" variant={row.kind === 'reps' ? 'primary' : 'secondary'} onPress={() => updateExercise(index, { kind: 'reps', count: '' })} /><AppButton label="Số giây" variant={row.kind === 'seconds' ? 'primary' : 'secondary'} onPress={() => updateExercise(index, { kind: 'seconds', count: '' })} /></View>
        <View style={styles.row}><PlannerField label={`Hiệp · bài ${index + 1}`} value={row.sets} numeric onChange={sets => updateExercise(index, { sets })} /><PlannerField label={`${row.kind === 'reps' ? 'Lần' : 'Giây'} · bài ${index + 1}`} value={row.count} numeric onChange={count => updateExercise(index, { count })} /><PlannerField label={`Tạ (kg) · bài ${index + 1}`} value={row.load} numeric onChange={load => updateExercise(index, { load })} /></View>
      </View>)}
      <Text style={styles.title}>Bữa ăn</Text>
      {draft.meals.map((meal, index) => { const update = (patch: Partial<typeof meal>) => onChange({ ...draft, meals: draft.meals.map((row, i) => i === index ? { ...row, ...patch } : row) }); return <View key={meal.name} style={styles.card}><Text style={styles.title}>{meal.name}</Text><PlannerField label={`${meal.name} · món ăn dự kiến`} value={meal.food} multiline onChange={food => update({ food })} /><View style={styles.row}><PlannerField label={`${meal.name} · giờ (HH:mm)`} value={meal.time} onChange={time => update({ time })} /><PlannerField label={`${meal.name} · kcal`} value={meal.kcal} numeric onChange={kcal => update({ kcal })} /></View></View>; })}
      <Text style={styles.note}>Chưa hỗ trợ lưu đồng thời bài tập và thực đơn. Nội dung này chỉ ở phiên hiện tại; đóng cửa sổ giữ bản soạn. Dùng quản lý lịch tập để sửa lịch workout đã lưu.</Text>
      {checking ? <Text accessibilityRole="alert" style={styles.note}>{validatePlannerDay(draft) ?? 'Thông tin hợp lệ. Chưa thể lưu vì thiếu API kế hoạch ăn và tập nguyên khối.'}</Text> : null}
      <View style={styles.row}><AppButton label="Đóng" variant="secondary" onPress={onClose} /><AppButton label="Lưu kế hoạch" disabled onPress={() => undefined} /></View>
      <AppButton label="Kiểm tra nội dung" variant="secondary" onPress={() => setChecking(true)} />
      <AppButton label="Lưu vào kho giáo án" variant="secondary" onPress={onLibrary} />
      <AppButton label="Quản lý lịch tập đã lưu" variant="secondary" onPress={onManage} />
      <AppButton label="Bỏ bản soạn ngày này" variant="secondary" onPress={() => setDiscard(true)} />
      {discard ? <View accessibilityRole="alert" style={styles.card}><Text style={styles.note}>Bỏ bản soạn? Lịch đã lưu và nhật ký được giữ nguyên.</Text><View style={styles.row}><AppButton label="Giữ lại" variant="secondary" onPress={() => setDiscard(false)} /><AppButton label="Bỏ bản soạn" onPress={() => { onChange({ title: '', workoutTime: '', exercises: [], meals: draft.meals.map(row => ({ ...row, food: '', time: '', kcal: '' })) }); setDiscard(false); }} /></View></View> : null}
    </View>
  </GymStarSheet>;
}
export const plannerStyles = StyleSheet.create({
  form: { gap: 14, padding: 8 }, field: { flex: 1, minWidth: 0, gap: 6 }, label: { ...typography.caption, color: palette.textSecondary },
  input: { ...typography.body, minHeight: 44, minWidth: 0, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.canvas, color: palette.textPrimary },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, title: { ...typography.h3, color: palette.textPrimary },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, card: { padding: 12, gap: 10, borderRadius: 14, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.brandSoft },
  note: { ...typography.bodySmall, color: palette.textSecondary }, close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, remove: { fontSize: 26, color: palette.textSecondary },
});
const styles = plannerStyles;
