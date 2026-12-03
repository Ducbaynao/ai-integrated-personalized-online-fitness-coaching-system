import React, { useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { nutritionApi, type ItemBody, type NutritionDay } from '@/features/nutrition/nutritionApi';
import { MealTypeSelector } from '@/components/ui/MealTypeSelector';
import { validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';
import { createCommandKey } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import { AppButton } from '@/design-system/components/AppButton';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { dailyDiaryQueryKeys } from '../dailyDiaryQueries';
import { useDiaryScope } from '../useDiaryScope';

export type NutritionDraft = {
  description: string; foodId: string; servings: string; mealType: ItemBody['mealType'];
  time: string; offset: string; pending: ItemBody | null; message: string;
};
export type NutritionDraftStore = Map<string, NutritionDraft>;
type Props = {
  studentId: string; dateKey: string; timezone: string; todayKey: string;
  day: NutritionDay | undefined; ready: boolean; visible: boolean; draftStore: NutritionDraftStore;
};

export function DayNutritionLogger({ studentId, dateKey, timezone, todayKey, day, ready, visible, draftStore }: Props) {
  const { user, activeCapability } = useAuth();
  const client = useQueryClient();
  const scope = studentId + ':' + dateKey + ':' + timezone;
  const [draft, setDraft] = useState<NutritionDraft>(() => draftStore.get(scope) ?? {
    description: '', foodId: '', servings: '1', mealType: 'OTHER', time: '12:00', offset: '',
    pending: null, message: '',
  });
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const matches = ready && day?.studentId === studentId && day.date === dateKey && day.timezone === timezone;
  const isLive = useDiaryScope(scope, visible && user?.id === studentId && activeCapability === 'STUDENT');
  const liveReady = useRef(matches);
  useLayoutEffect(() => { liveReady.current = matches; }, [matches]);
  const foods = useQuery({
    queryKey: ['nutrition', studentId, 'foods'], queryFn: () => nutritionApi.foods(),
    enabled: visible && user?.id === studentId && activeCapability === 'STUDENT',
  });
  const change = (patch: Partial<NutritionDraft>) => {
    if (!isLive()) return;
    const next = { ...draft, ...patch };
    draftStore.set(scope, next);
    setDraft(next);
  };
  const update = (patch: Partial<NutritionDraft>) => {
    if (!lock.current && !draft.pending) change({ ...patch, message: '' });
  };
  const save = async () => {
    if (!isLive() || !liveReady.current || lock.current || dateKey > todayKey) return;
    let body = draft.pending;
    if (!body) {
      const offsets = validProposalOffsets(timezone, dateKey + 'T' + draft.time);
      const chosen = offsets.length === 1 ? offsets[0] : offsets.find((o) => o.offset === draft.offset);
      if (!chosen) { change({ message: 'Giờ không tồn tại hoặc bị lặp. Hãy chọn giờ và UTC offset hợp lệ.' }); return; }
      const servings = Number(draft.servings.replace(',', '.'));
      const food = foods.data?.find((f) => f.id === draft.foodId && f.quantificationStatus === 'LOGGABLE');
      if (draft.foodId && (!food || !Number.isFinite(servings) || servings <= 0 || !/^\d+(?:[.,]\d{1,6})?$/.test(draft.servings))) {
        change({ message: 'Chọn món còn dùng được và số khẩu phần dương, tối đa 6 chữ số thập phân.' }); return;
      }
      if (!draft.foodId && (!draft.description.trim() || draft.description.trim().length > 200)) {
        change({ message: 'Nhập mô tả bữa ăn từ 1 đến 200 ký tự.' }); return;
      }
      body = {
        timezone, consumedAt: new Date(chosen.instant).toISOString(), mealType: draft.mealType,
        description: draft.foodId ? null : draft.description.trim(), privateFoodId: draft.foodId || null,
        servings: draft.foodId ? servings : null, commandKey: createCommandKey(),
      };
    }
    lock.current = true;
    setBusy(true);
    change({ pending: body, message: 'Ăn uống: đang lưu…' });
    try {
      await nutritionApi.addItem(dateKey, body, { shouldContinue: () => isLive() && liveReady.current });
      if (!isLive()) return;
      change({ pending: null, description: '', foodId: '', servings: '1',
        message: 'Ăn uống: đã lưu bữa ăn. Chưa tự xác nhận đủ ngày; phần tập lưu riêng.' });
      void client.invalidateQueries({ queryKey: dailyDiaryQueryKeys.all });
      void client.invalidateQueries({ queryKey: ['nutrition', studentId] });
    } catch (error) {
      if (!isLive()) return;
      if (error instanceof ApiError && [400, 403, 404, 409, 422].includes(error.status)) {
        change({ pending: null, message: error.status === 409
          ? 'Ăn uống: dữ liệu hoặc múi giờ đã đổi. Tải lại ngày và kiểm tra trước khi lưu.'
          : 'Ăn uống: chưa lưu. Kiểm tra dữ liệu và quyền rồi thử lại.' });
        void client.invalidateQueries({ queryKey: dailyDiaryQueryKeys.dayNutrition(studentId, dateKey, timezone) });
      } else {
        change({ pending: body, message: 'Ăn uống: chưa rõ kết quả. Bản nháp và lệnh được giữ; thử lại đúng lệnh để tránh ghi trùng.' });
      }
    } finally {
      lock.current = false;
      if (isLive()) setBusy(false);
    }
  };
  const offsets = validProposalOffsets(timezone, dateKey + 'T' + draft.time);
  const disabled = busy || Boolean(draft.pending);
  return (
    <View style={styles.form}>
      <Text style={styles.help}>Chỉ ghi ăn uống cũng được. Tập luyện và bữa ăn lưu riêng; lỗi một phần không làm mất phần đã lưu.</Text>
      <Text style={styles.help}>{dateKey} · {timezone}</Text>
      <MealTypeSelector value={draft.mealType} onChange={(mealType) => update({ mealType })} disabled={disabled} />
      <Text style={styles.label}>Giờ ăn (HH:mm)</Text>
      <TextInput testID="diary-food-time" accessibilityLabel="Giờ ăn" style={styles.input} value={draft.time}
        onChangeText={(time) => update({ time, offset: '' })} editable={!disabled} />
      {offsets.length > 1 ? offsets.map((o) => (
        <AppButton key={o.offset} label={'UTC ' + o.offset + (draft.offset === o.offset ? ' ✓' : '')}
          variant="secondary" disabled={disabled} onPress={() => update({ offset: o.offset })} />
      )) : null}
      <Text style={styles.label}>Mô tả bữa ăn chưa định lượng</Text>
      <TextInput testID="diary-food-description" accessibilityLabel="Mô tả bữa ăn" multiline maxLength={200}
        placeholder="Ví dụ: Sáng ăn phở, trưa cơm gà…" style={[styles.input, styles.description]}
        value={draft.description} editable={!disabled && !draft.foodId}
        onChangeText={(description) => update({ description })} />
      <Text style={styles.help}>Mô tả được lưu với năng lượng chưa xác định. Tổng kcal cả ngày tự báo chưa được hỗ trợ; không tạo món hoặc khẩu phần giả.</Text>
      <Text style={styles.label}>Hoặc dùng món riêng đã có</Text>
      <Pressable accessibilityRole="radio" accessibilityState={{ checked: !draft.foodId, disabled }}
        disabled={disabled} onPress={() => update({ foodId: '' })} style={styles.choice}>
        <Text style={styles.help}>{!draft.foodId ? '● ' : '○ '}Chỉ lưu mô tả</Text>
      </Pressable>
      {foods.isError ? <AppButton label="Tải lại món riêng" variant="secondary" onPress={() => void foods.refetch()} /> : null}
      {(foods.data ?? []).filter((f) => f.quantificationStatus === 'LOGGABLE').map((food) => (
        <Pressable key={food.id} testID={'diary-food-' + food.id} accessibilityRole="radio"
          accessibilityState={{ checked: draft.foodId === food.id, disabled }} disabled={disabled}
          style={styles.choice} onPress={() => update({ foodId: food.id })}>
          <Text style={styles.help}>{draft.foodId === food.id ? '● ' : '○ '}{food.name} · {food.servingLabel} · người dùng tự khai</Text>
        </Pressable>
      ))}
      {draft.foodId ? <TextInput accessibilityLabel="Số khẩu phần" testID="diary-food-servings"
        style={styles.input} keyboardType="decimal-pad" value={draft.servings} editable={!disabled}
        onChangeText={(servings) => update({ servings })} /> : null}
      <Text accessibilityLiveRegion="polite" testID="diary-food-status" style={styles.help}>
        {draft.message || 'Ăn uống: chưa lưu bản nháp mới'}
      </Text>
      <AppButton testID="diary-food-save" label={draft.pending ? 'Thử lại đúng lệnh lưu bữa ăn' : 'Lưu bữa ăn'}
        loading={busy} disabled={!matches || dateKey > todayKey || !visible} onPress={() => void save()} />
      {dateKey > todayKey ? <Text style={styles.help}>Chưa ghi thực tế cho ngày tương lai.</Text> : null}
    </View>
  );
}
const styles = StyleSheet.create({
  form: { gap: spacing.sm },
  label: { ...typography.label, color: colors.neutral[900] },
  help: { ...typography.bodySmall, color: colors.neutral[500] },
  input: { ...typography.body, padding: spacing.md, borderWidth: 1, borderColor: colors.neutral[200],
    borderRadius: radius.md, color: colors.neutral[900], backgroundColor: colors.neutral[0], minHeight: 48 },
  description: { minHeight: 96, textAlignVertical: 'top' },
  choice: { minHeight: 44, justifyContent: 'center', padding: spacing.sm, borderRadius: radius.sm,
    backgroundColor: colors.neutral[50] },
});
