import { Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import type { PlanRangeDay, PlanRangeExerciseItem } from '@/types/aiAgent';

export interface PlanRangeEditorCardProps {
  selectedDayKey: string;
  activeRangeDay: PlanRangeDay | undefined;
  submitting: boolean;
  validationStatus: string | null;
  onDirtyChange: (dirty: boolean) => void;
  onSaveDayPatch: (rangeDayUpdates: Record<string, unknown>) => void;
  onRevalidate: () => void;
}

type EditableRow = {
  itemId: string;
  displayName: string;
  source: string;
  sets: string;
  kind: 'REPS' | 'DURATION';
  count: string;
  restSeconds: string;
  load: string;
  time: string;
  notes: string;
};

function toEditableRows(dayKey: string, exercises: PlanRangeExerciseItem[] | undefined): EditableRow[] {
  if (!Array.isArray(exercises)) return [];
  return exercises.map((ex, idx) => ({
    itemId: ex.itemId && ex.itemId.trim() ? ex.itemId : `wf21-${dayKey}-${ex.sequenceNumber ?? idx + 1}`,
    displayName: ex.displayName,
    source: ex.source,
    sets: ex.sets !== null && ex.sets !== undefined ? String(ex.sets) : '',
    kind: ex.kind === 'DURATION' ? 'DURATION' : 'REPS',
    count: ex.count !== null && ex.count !== undefined ? String(ex.count) : '',
    restSeconds: ex.restSeconds !== null && ex.restSeconds !== undefined ? String(ex.restSeconds) : '',
    load: ex.load ?? '',
    time: ex.time ?? '',
    notes: ex.notes ?? '',
  }));
}

export function PlanRangeEditorCard({
  selectedDayKey,
  activeRangeDay,
  submitting,
  validationStatus,
  onDirtyChange,
  onSaveDayPatch,
  onRevalidate,
}: PlanRangeEditorCardProps) {
  const [isRestDay, setIsRestDay] = useState<boolean>(Boolean(activeRangeDay?.isRestDay));
  const [focus, setFocus] = useState<string>(activeRangeDay?.focus ?? '');
  const [estimatedMinutes, setEstimatedMinutes] = useState<string>(
    typeof activeRangeDay?.estimatedDurationMinutes === 'number'
      ? String(activeRangeDay.estimatedDurationMinutes)
      : '',
  );
  const [rows, setRows] = useState<EditableRow[]>(() => toEditableRows(selectedDayKey, activeRangeDay?.exercises));
  const [removedIds, setRemovedIds] = useState<string[]>([]);

  const [newCustomName, setNewCustomName] = useState('');
  const [newCustomConfirmed, setNewCustomConfirmed] = useState(false);
  const [newCustomSets, setNewCustomSets] = useState('3');
  const [newCustomCount, setNewCustomCount] = useState('10');
  const [newCustomTime, setNewCustomTime] = useState('');
  const [pendingAdds, setPendingAdds] = useState<Record<string, unknown>[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);

  const markDirty = () => {
    onDirtyChange(true);
    setLocalError(null);
  };

  const updateRow = (itemId: string, patch: Partial<EditableRow>) => {
    setRows((prev) => prev.map((r) => (r.itemId === itemId ? { ...r, ...patch } : r)));
    markDirty();
  };

  const handleRemoveRow = (itemId: string) => {
    setRows((prev) => prev.filter((r) => r.itemId !== itemId));
    setRemovedIds((prev) => [...prev, itemId]);
    markDirty();
  };

  const handleAddCustom = () => {
    if (!newCustomName.trim()) {
      setLocalError('Nhập tên bài tự nhập trước khi thêm.');
      return;
    }
    if (!newCustomConfirmed) {
      setLocalError('Vui lòng xác nhận bài tự nhập trước khi thêm vào ngày.');
      return;
    }
    const op: Record<string, unknown> = {
      op: 'ADD_ITEM',
      source: 'CUSTOM',
      displayName: newCustomName.trim(),
      confirmationState: 'USER_CONFIRMED_CUSTOM',
      sets: Number(newCustomSets) || 3,
      kind: 'REPS',
      count: Number(newCustomCount) || 10,
      restSeconds: 60,
    };
    if (newCustomTime.trim()) {
      op.time = newCustomTime.trim();
    }
    setPendingAdds((prev) => [...prev, op]);
    setRows((prev) => [
      ...prev,
      {
        itemId: `pending-custom-${prev.length + 1}`,
        displayName: newCustomName.trim(),
        source: 'CUSTOM',
        sets: newCustomSets || '3',
        kind: 'REPS',
        count: newCustomCount || '10',
        restSeconds: '60',
        load: '',
        time: newCustomTime.trim(),
        notes: '',
      },
    ]);
    setNewCustomName('');
    setNewCustomConfirmed(false);
    setNewCustomTime('');
    markDirty();
  };

  const hasPhases = !isRestDay && rows[0]?.notes.includes('khởi động 8 phút')
    && rows[rows.length - 1]?.notes.includes('thả lỏng 5 phút');
  const computedMinutes = hasPhases ? Math.ceil(rows.reduce((total, row, i) => {
    const sets = Number(row.sets);
    return total + (i ? 60 : 0) + sets * Number(row.count) * (row.kind === 'REPS' ? 3 : 1)
      + Math.max(0, sets - 1) * Number(row.restSeconds);
  }, 13 * 60) / 60) : null;

  const handleSave = () => {
    const exerciseOps: Record<string, unknown>[] = [];
    for (const rid of removedIds) {
      exerciseOps.push({ op: 'REMOVE_ITEM', itemId: rid });
    }
    for (const r of rows) {
      if (r.itemId.startsWith('pending-custom-')) continue;
      const updateOp: Record<string, unknown> = {
        op: 'UPDATE_ITEM',
        itemId: r.itemId,
        kind: r.kind,
      };
      if (r.sets.trim()) updateOp.sets = Number(r.sets.trim());
      if (r.count.trim()) updateOp.count = Number(r.count.trim());
      if (r.restSeconds.trim()) updateOp.restSeconds = Number(r.restSeconds.trim());
      updateOp.load = r.load.trim() ? r.load.trim() : null;
      updateOp.time = r.time.trim() ? r.time.trim() : null;
      updateOp.notes = r.notes.trim() ? r.notes.trim() : null;
      exerciseOps.push(updateOp);
    }
    for (const addOp of pendingAdds) {
      exerciseOps.push(addOp);
    }

    const updates: Record<string, unknown> = {
      date: selectedDayKey,
      isRestDay,
      focus: focus.trim() || null,
      estimatedDurationMinutes: computedMinutes ?? (estimatedMinutes.trim() ? Number(estimatedMinutes.trim()) : null),
      exerciseOps,
    };
    onSaveDayPatch(updates);
  };

  return (
    <View testID="wf-range-editor-card" style={styles.card}>
      <Text style={styles.sectionTitle}>Chỉnh sửa ngày {selectedDayKey}</Text>

      {validationStatus === 'INVALIDATED' ? (
        <View testID="wf-validation-invalidated-banner" style={styles.warningBox}>
          <Text style={styles.warningText}>
            Bản nháp đã được chỉnh sửa — kết quả kiểm chứng cũ không còn hiệu lực. Vui lòng bấm Kiểm chứng lại trước khi lưu vào kho.
          </Text>
        </View>
      ) : null}

      <View style={styles.rowGap}>
        <Pressable
          testID="wf-range-toggle-rest"
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isRestDay }}
          disabled={submitting}
          onPress={() => {
            setIsRestDay((prev) => !prev);
            markDirty();
          }}
          style={[styles.chip, isRestDay && styles.chipActive]}
        >
          <Text style={styles.caption}>Đánh dấu ngày nghỉ</Text>
        </Pressable>
      </View>

      {!isRestDay ? (
        <>
          <Text style={styles.label}>Trọng tâm buổi tập</Text>
          <TextInput
            testID="wf-range-edit-focus"
            accessibilityLabel="Trọng tâm buổi tập"
            value={focus}
            onChangeText={(v) => { setFocus(v); markDirty(); }}
            placeholder="Ví dụ: Toàn thân"
            placeholderTextColor={palette.textSecondary}
            style={styles.input}
          />

          <Text style={styles.label}>Thời lượng ước tính (phút)</Text>
          <TextInput
            testID="wf-range-edit-duration"
            accessibilityLabel="Thời lượng ước tính tính bằng phút"
            editable={!hasPhases}
            value={computedMinutes == null ? estimatedMinutes : String(computedMinutes)}
            onChangeText={(v) => { setEstimatedMinutes(v); markDirty(); }}
            keyboardType="numeric"
            placeholder="Chưa nhập"
            placeholderTextColor={palette.textSecondary}
            style={styles.input}
          />

          {rows.map((r, idx) => (
            <View key={r.itemId} testID={`wf-range-edit-item-${idx}`} style={styles.itemCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>
                  {r.displayName} · {r.source}
                </Text>
                {!r.itemId.startsWith('pending-custom-') ? (
                  <Pressable
                    testID={`wf-range-remove-item-${idx}`}
                    accessibilityRole="button"
                    onPress={() => handleRemoveRow(r.itemId)}
                  >
                    <Text style={styles.dangerLink}>Xóa</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption}>Hiệp</Text>
                  <TextInput
                    testID={`wf-range-item-sets-${idx}`}
                    value={r.sets}
                    onChangeText={(v) => updateRow(r.itemId, { sets: v })}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption}>{r.kind === 'DURATION' ? 'Giây' : 'Lần'}</Text>
                  <TextInput
                    testID={`wf-range-item-count-${idx}`}
                    value={r.count}
                    onChangeText={(v) => updateRow(r.itemId, { count: v })}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption}>Giờ (HH:mm)</Text>
                  <TextInput
                    testID={`wf-range-item-time-${idx}`}
                    accessibilityLabel={`Giờ tập bài ${r.displayName}`}
                    value={r.time}
                    onChangeText={(v) => updateRow(r.itemId, { time: v })}
                    placeholder="18:00"
                    placeholderTextColor={palette.textSecondary}
                    style={styles.input}
                  />
                </View>
              </View>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption}>Mức tạ</Text>
                  <TextInput
                    testID={`wf-range-item-load-${idx}`}
                    value={r.load}
                    onChangeText={(v) => updateRow(r.itemId, { load: v })}
                    placeholder="Chưa nhập"
                    placeholderTextColor={palette.textSecondary}
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption}>Nghỉ (giây)</Text>
                  <TextInput
                    testID={`wf-range-item-rest-${idx}`}
                    value={r.restSeconds}
                    onChangeText={(v) => updateRow(r.itemId, { restSeconds: v })}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
              </View>
            </View>
          ))}

          <View style={styles.itemCard}>
            <Text style={styles.label}>Thêm bài tự nhập (không thêm vào thư viện)</Text>
            <TextInput
              testID="wf-range-add-custom-name"
              value={newCustomName}
              onChangeText={setNewCustomName}
              placeholder="Tên bài tập tự nhập"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />
            <View style={styles.rowGap}>
              <TextInput
                testID="wf-range-add-custom-sets"
                value={newCustomSets}
                onChangeText={setNewCustomSets}
                keyboardType="numeric"
                placeholder="Hiệp"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                testID="wf-range-add-custom-count"
                value={newCustomCount}
                onChangeText={setNewCustomCount}
                keyboardType="numeric"
                placeholder="Lần"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                testID="wf-range-add-custom-time"
                value={newCustomTime}
                onChangeText={setNewCustomTime}
                placeholder="18:30"
                style={[styles.input, { flex: 1 }]}
              />
            </View>
            <Pressable
              testID="wf-range-confirm-custom"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: newCustomConfirmed }}
              onPress={() => setNewCustomConfirmed((p) => !p)}
              style={[styles.chip, newCustomConfirmed && styles.chipActive]}
            >
              <Text style={styles.caption}>Xác nhận dùng bài tự nhập này</Text>
            </Pressable>
            <Pressable
              testID="wf-range-add-custom-btn"
              accessibilityRole="button"
              onPress={handleAddCustom}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Thêm bài vào ngày</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {localError ? <Text style={styles.dangerText}>{localError}</Text> : null}

      <View style={styles.rowGap}>
        <Pressable
          testID="wf-range-save-patch-btn"
          accessibilityRole="button"
          accessibilityLabel="Cập nhật ngày trong bản nháp"
          disabled={submitting}
          onPress={handleSave}
          style={[styles.primaryBtn, { flex: 1 }, submitting && styles.disabled]}
        >
          <Text style={styles.primaryBtnText}>Cập nhật ngày</Text>
        </Pressable>

        {validationStatus !== 'PASSED' ? (
          <Pressable
            testID="wf-range-revalidate-btn"
            accessibilityRole="button"
            accessibilityLabel="Kiểm chứng lại giáo án"
            disabled={submitting}
            onPress={onRevalidate}
            style={[styles.secondaryBtn, { flex: 1 }, submitting && styles.disabled]}
          >
            <Text style={styles.secondaryBtnText}>Kiểm chứng lại</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    backgroundColor: palette.surface,
    gap: spacing.xs,
  },
  sectionTitle: { ...typography.label, color: palette.textPrimary },
  label: { ...typography.label, color: palette.textPrimary },
  caption: { ...typography.caption, color: palette.textSecondary },
  warningBox: {
    borderWidth: 1,
    borderColor: palette.warningText ?? palette.border,
    borderRadius: radius.sm,
    padding: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  warningText: { ...typography.caption, color: palette.warningText ?? palette.textPrimary },
  dangerText: { ...typography.caption, color: palette.dangerText },
  dangerLink: { ...typography.caption, color: palette.dangerText, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    color: palette.textPrimary,
    backgroundColor: palette.surface,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    padding: spacing.xs,
    gap: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chip: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  chipActive: { borderColor: palette.primary, backgroundColor: palette.surface },
  primaryBtn: {
    backgroundColor: palette.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  primaryBtnText: { ...typography.label, color: palette.surface },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: palette.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  secondaryBtnText: { ...typography.label, color: palette.primary },
  disabled: { opacity: 0.5 },
});
