import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { DateInputField } from '@/components/ui/DateInputField';
import { PlannerDayDraft, rebasePlannerPreview } from '../plannerDraft';
import { GymStarSheet } from './GymStarSheet';
import { PlannerField, plannerStyles as styles } from './PlannerDayEditor';

export function PlannerLibrary({ date, days, onClose, onWorkoutPlans }: { date: string; days: Record<string, PlannerDayDraft>; onClose: () => void; onWorkoutPlans: () => void }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [start, setStart] = useState(date);
  const [preview, setPreview] = useState(false);
  let rebased: Record<string, PlannerDayDraft> = {};
  let invalid = false;
  try { rebased = rebasePlannerPreview(days, start); } catch { invalid = true; }
  return <GymStarSheet title="Kho giáo án" onClose={onClose}><View style={styles.form} testID="planner-library">
    {!creating ? <>
      <AppButton label="+ Tạo giáo án từ bản soạn" variant="secondary" onPress={() => setCreating(true)} />
      <Text style={styles.note}>Chưa hỗ trợ kho mẫu gồm bài tập và thực đơn. Các kế hoạch tập luyện đã lưu vẫn có trong mục riêng.</Text>
      <AppButton label="Kế hoạch tập luyện đã lưu" variant="secondary" onPress={onWorkoutPlans} />
    </> : <>
      <PlannerField label="Tên giáo án" value={name} onChange={setName} />
      <DateInputField isDark={false} label="Ngày bắt đầu xem thử" value={start} onChange={setStart} />
      <Text style={styles.note}>Xem thử thay đổi ngày bắt đầu, giữ khoảng cách giữa các ngày trong bản soạn. Chưa áp dụng vào lịch.</Text>
      <AppButton label="Xem trước" variant="secondary" disabled={invalid || !Object.keys(days).length} onPress={() => setPreview(true)} />
      {invalid ? <Text accessibilityRole="alert" style={styles.note}>Chọn ngày hợp lệ.</Text> : null}
      {!Object.keys(days).length ? <Text style={styles.note}>Chưa có bản soạn ngày để xem trước.</Text> : null}
      {preview && !invalid ? <View testID="planner-library-preview" style={{ gap: 12 }}><Text style={styles.title}>{name.trim() || 'Giáo án chưa đặt tên'}</Text>{Object.entries(rebased).map(([day, draft]) => <View key={day} style={styles.card}><Text style={styles.title}>{day.split('-').reverse().join('/')} · {draft.title || 'Chưa đặt tên'}</Text><Text style={styles.note}>{draft.workoutTime || 'Chưa có giờ tập'}</Text>{draft.exercises.map((exercise, i) => <Text key={i} style={styles.note}>{exercise.name} · {exercise.sets || '—'} hiệp × {exercise.count || '—'} {exercise.kind === 'reps' ? 'lần' : 'giây'} · {exercise.load || '—'} kg</Text>)}{draft.meals.filter(meal => meal.food).map(meal => <Text key={meal.name} style={styles.note}>{meal.name} · {meal.time || '—'} · {meal.food} · {meal.kcal || '—'} kcal dự kiến</Text>)}</View>)}</View> : null}
      <AppButton label="Lưu giáo án" disabled onPress={() => undefined} />
      <AppButton label="Áp dụng vào lịch" disabled onPress={() => undefined} />
      <Text style={styles.note}>Chưa hỗ trợ lưu mẫu hoặc áp dụng đồng thời bài tập và bữa ăn. Không có dữ liệu nào được ghi từ màn này.</Text>
      <AppButton label="Quay lại kho" variant="secondary" onPress={() => { setCreating(false); setPreview(false); }} />
    </>}
  </View></GymStarSheet>;
}
