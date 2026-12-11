import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import type {
  NutritionFoodCandidateOption,
  NutritionMacroTotals,
  NutritionMealPlanDay,
  NutritionMealPlanFinding,
  NutritionNutrientComparison,
} from '@/types/aiAgent';

export interface NutritionMealPlanEditorCardProps {
  selectedDayKey: string;
  activeDay: NutritionMealPlanDay | undefined;
  dayFindings: NutritionMealPlanFinding[];
  submitting: boolean;
  validationStatus: string | null;
  mealPlanValidationPending: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaveDayPatch: (mealDayUpdates: Record<string, unknown>) => void;
  onRevalidate: () => void;
}

type EditableMealRow = {
  itemId: string;
  mealSlot: string;
  foodNameQuery: string;
  catalogFoodId: string | null;
  catalogFoodName: string | null;
  quantity: string;
  basis: 'GRAM' | 'SERVING' | 'MILLILITRE';
  portionLabel: string;
  preparationState: 'RAW' | 'COOKED' | 'UNSPECIFIED';
  resolutionStatus: string | null;
  allergenVerificationStatus: string | null;
  restrictionVerificationStatus: string | null;
  preparationStatus: string | null;
  computedNutrients: NutritionMacroTotals | null;
  computedGrams: number | null;
  missingNutrients: string[];
  candidateOptions: NutritionFoodCandidateOption[];
  availablePortions: { label: string }[];
};

const MEAL_SLOTS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const;
const BASES: ('GRAM' | 'SERVING' | 'MILLILITRE')[] = ['GRAM', 'SERVING', 'MILLILITRE'];
const PREP_STATES: ('RAW' | 'COOKED' | 'UNSPECIFIED')[] = ['RAW', 'COOKED', 'UNSPECIFIED'];

function formatMacroValue(val: number | null | undefined, unit: string): string {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return 'Thiếu dữ liệu';
  }
  return `${val} ${unit}`;
}

function formatDeltaValue(val: number | null | undefined, unit: string): string {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return 'Chưa tính';
  }
  const sign = val > 0 ? '+' : '';
  return `${sign}${val} ${unit}`;
}

function toEditableRows(day: NutritionMealPlanDay | undefined): EditableMealRow[] {
  if (!day || !Array.isArray(day.meals)) return [];
  const rows: EditableMealRow[] = [];
  for (const meal of day.meals) {
    const slot = meal.mealSlot || 'BREAKFAST';
    const items = Array.isArray(meal.items) ? meal.items : [];
    for (const it of items) {
      const basisUpper = String(it.basis || 'GRAM').toUpperCase();
      const basis: 'GRAM' | 'SERVING' | 'MILLILITRE' =
        basisUpper === 'SERVING' ? 'SERVING' : basisUpper === 'MILLILITRE' ? 'MILLILITRE' : 'GRAM';
      const prepUpper = String(it.preparationState || 'UNSPECIFIED').toUpperCase();
      const prep: 'RAW' | 'COOKED' | 'UNSPECIFIED' =
        prepUpper === 'RAW' ? 'RAW' : prepUpper === 'COOKED' ? 'COOKED' : 'UNSPECIFIED';
      rows.push({
        itemId: it.itemId,
        mealSlot: slot,
        foodNameQuery: it.foodNameQuery ?? it.catalogFoodName ?? '',
        catalogFoodId: it.catalogFoodId ?? null,
        catalogFoodName: it.catalogFoodName ?? null,
        quantity: it.quantity !== null && it.quantity !== undefined ? String(it.quantity) : '',
        basis,
        portionLabel: it.portionLabel ?? '',
        preparationState: prep,
        resolutionStatus: it.resolutionStatus ?? null,
        allergenVerificationStatus: it.allergenVerificationStatus ?? null,
        restrictionVerificationStatus: it.restrictionVerificationStatus ?? null,
        preparationStatus: it.preparationStatus ?? null,
        computedNutrients: it.computedNutrients ?? null,
        computedGrams: it.computedGrams ?? null,
        missingNutrients: Array.isArray(it.missingNutrients) ? it.missingNutrients : [],
        candidateOptions: Array.isArray(it.candidateOptions) ? it.candidateOptions : [],
        availablePortions: Array.isArray(it.availablePortions) ? it.availablePortions : [],
      });
    }
  }
  return rows;
}

function nutrientLabel(code: string): string {
  switch (code) {
    case 'CALORIES':
      return 'Năng lượng (kcal)';
    case 'PROTEIN':
      return 'Protein (g)';
    case 'CARBOHYDRATE':
      return 'Carbohydrate (g)';
    case 'FAT':
      return 'Fat (g)';
    default:
      return code;
  }
}

export function NutritionMealPlanEditorCard({
  selectedDayKey,
  activeDay,
  dayFindings,
  submitting,
  validationStatus,
  mealPlanValidationPending,
  onDirtyChange,
  onSaveDayPatch,
  onRevalidate,
}: NutritionMealPlanEditorCardProps) {
  const [notes, setNotes] = useState<string>(activeDay?.notes ?? '');
  const [rows, setRows] = useState<EditableMealRow[]>(() => toEditableRows(activeDay));
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [pendingAdds, setPendingAdds] = useState<Record<string, unknown>[]>([]);

  const [newMealSlot, setNewMealSlot] = useState<(typeof MEAL_SLOTS)[number]>('SNACK');
  const [newFoodQuery, setNewFoodQuery] = useState('');
  const [newQuantity, setNewQuantity] = useState('100');
  const [newBasis, setNewBasis] = useState<'GRAM' | 'SERVING' | 'MILLILITRE'>('GRAM');
  const [newPortionLabel, setNewPortionLabel] = useState('');
  const [newPrepState, setNewPrepState] = useState<'RAW' | 'COOKED' | 'UNSPECIFIED'>('UNSPECIFIED');
  const [localError, setLocalError] = useState<string | null>(null);

  const markDirty = () => {
    onDirtyChange(true);
    setLocalError(null);
  };

  const updateRow = (itemId: string, patch: Partial<EditableMealRow>) => {
    setRows((prev) => prev.map((r) => (r.itemId === itemId ? { ...r, ...patch } : r)));
    markDirty();
  };

  const handleSelectCandidate = (itemId: string, candidate: NutritionFoodCandidateOption) => {
    setRows((prev) =>
      prev.map((r) =>
        r.itemId === itemId
          ? {
              ...r,
              catalogFoodId: candidate.catalogFoodId,
              catalogFoodName: candidate.name,
              foodNameQuery: candidate.name,
              availablePortions: candidate.portions ?? [],
            }
          : r,
      ),
    );
    markDirty();
  };

  const handleRemoveRow = (itemId: string) => {
    if (rows.length + pendingAdds.length <= 1) {
      setLocalError('Mỗi ngày cần giữ lại ít nhất 1 món ăn.');
      return;
    }
    setRows((prev) => prev.filter((r) => r.itemId !== itemId));
    setRemovedIds((prev) => [...prev, itemId]);
    markDirty();
  };

  const handleAddFoodItem = () => {
    const trimmedQuery = newFoodQuery.trim();
    if (!trimmedQuery) {
      setLocalError('Nhập tên thực phẩm muốn thêm.');
      return;
    }
    const qty = Number(newQuantity.trim());
    if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
      setLocalError('Số lượng phải lớn hơn 0 và không vượt quá 10000.');
      return;
    }
    const op: Record<string, unknown> = {
      op: 'ADD',
      mealSlot: newMealSlot,
      foodNameQuery: trimmedQuery,
      quantity: qty,
      basis: newBasis,
      preparationState: newPrepState,
    };
    if (newPortionLabel.trim()) {
      op.portionLabel = newPortionLabel.trim();
    }
    setPendingAdds((prev) => [...prev, op]);
    setNewFoodQuery('');
    setNewPortionLabel('');
    markDirty();
  };

  const handleSave = () => {
    setLocalError(null);
    const itemOps: Record<string, unknown>[] = [];
    for (const rid of removedIds) {
      itemOps.push({ op: 'REMOVE', itemId: rid });
    }
    for (const row of rows) {
      const qty = Number(row.quantity.trim());
      if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
        setLocalError(`Số lượng của "${row.catalogFoodName || row.foodNameQuery || row.itemId}" phải > 0 và <= 10000.`);
        return;
      }
      if (!row.catalogFoodId && !row.foodNameQuery.trim()) {
        setLocalError('Tên thực phẩm không được để trống.');
        return;
      }
      const updateOp: Record<string, unknown> = {
        op: 'UPDATE',
        itemId: row.itemId,
        quantity: qty,
        basis: row.basis,
        preparationState: row.preparationState,
        portionLabel: row.portionLabel.trim() || null,
      };
      if (row.catalogFoodId) {
        updateOp.catalogFoodId = row.catalogFoodId;
      }
      if (row.foodNameQuery.trim()) {
        updateOp.foodNameQuery = row.foodNameQuery.trim();
      }
      itemOps.push(updateOp);
    }
    for (const addOp of pendingAdds) {
      itemOps.push(addOp);
    }

    const mealDayUpdates: Record<string, unknown> = {
      date: selectedDayKey,
      notes: notes.trim() || null,
      itemOps,
    };
    onSaveDayPatch(mealDayUpdates);
  };

  const targetComp = activeDay?.targetComparison ?? null;
  const nutrientsMap = targetComp?.nutrients ?? {};
  const nutrientEntries = Object.values(nutrientsMap) as NutritionNutrientComparison[];
  const mealsList = Array.isArray(activeDay?.meals) ? activeDay.meals : [];

  return (
    <View testID="wf-meal-plan-editor-card" style={styles.card}>
      {/* Day summary header */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Thực đơn ngày {selectedDayKey}</Text>
        <View style={styles.badgeRow}>
          <Text
            testID="wf-meal-day-totals-badge"
            style={[
              styles.badge,
              activeDay?.totalsComplete ? styles.badgeOk : styles.badgeWarn,
            ]}
          >
            {activeDay?.totalsComplete ? 'Đủ dữ liệu tính tổng' : 'Thiếu dữ liệu tính tổng'}
          </Text>
          <Text
            testID="wf-meal-day-validation-badge"
            style={[
              styles.badge,
              activeDay?.fullyValidated
                ? styles.badgeOk
                : activeDay?.validationStatus === 'CONFLICT_DETECTED'
                  ? styles.badgeError
                  : styles.badgeWarn,
            ]}
          >
            {activeDay?.validationStatus ?? validationStatus ?? 'NOT_VALIDATED'}
          </Text>
        </View>
      </View>

      {activeDay?.dayType ? (
        <Text style={styles.caption}>
          Loại ngày: {activeDay.dayType} · Nguồn: {activeDay.dayTypeSource ?? 'UNKNOWN'} ({activeDay.dayTypeVerificationStatus ?? 'UNVERIFIED'})
        </Text>
      ) : null}

      {/* Day Totals */}
      <View style={styles.subBox}>
        <Text style={styles.label}>Tổng dinh dưỡng ngày (tính bằng code từ Food DB)</Text>
        {activeDay?.totalsComplete && activeDay.totals ? (
          <Text testID="wf-meal-day-totals-text" style={styles.bodyText}>
            {activeDay.totals.energyKcal} kcal · P {activeDay.totals.proteinG}g · C {activeDay.totals.carbohydrateG}g · F {activeDay.totals.fatG}g
          </Text>
        ) : (
          <Text testID="wf-meal-day-totals-missing" style={styles.warningText}>
            Chưa đủ dữ liệu để tính tổng ngày (thiếu quy đổi hoặc chỉ số Food DB — không tự thay bằng 0).
          </Text>
        )}
      </View>

      {/* Target & Delta Comparison */}
      <View testID="wf-meal-target-comparison" style={styles.subBox}>
        <Text style={styles.label}>
          Đối chiếu Nutrition Target
          {targetComp?.targetVersionNumber != null ? ` (v${targetComp.targetVersionNumber})` : ''}
        </Text>
        {targetComp?.effectiveFrom || targetComp?.effectiveUntil ? (
          <Text style={styles.caption}>
            Hiệu lực: {targetComp.effectiveFrom ?? '—'} → {targetComp.effectiveUntil ?? 'Không giới hạn'}
          </Text>
        ) : null}
        {!targetComp ? (
          <Text style={styles.warningText}>
            Chưa có kết quả đối chiếu target (cần tính & kiểm chứng lại).
          </Text>
        ) : !targetComp.targetEffectiveOnDate ? (
          <Text style={styles.warningText}>
            Target hiện tại không hiệu lực vào ngày {selectedDayKey}.
          </Text>
        ) : (
          <>
            {nutrientEntries.map((nc) => (
              <View key={nc.nutrientCode} style={styles.targetRow}>
                <Text style={styles.captionStrong}>{nutrientLabel(nc.nutrientCode)}</Text>
                <Text style={styles.caption}>
                  Thực đơn: {formatMacroValue(nc.measuredTotal, nc.measuredUnit ?? '')} · Target:{' '}
                  {nc.targetPresent
                    ? formatMacroValue(nc.targetAmount, nc.targetUnit ?? '')
                    : 'Không có target'}
                </Text>
                <Text style={styles.caption}>
                  Chênh lệch:{' '}
                  {nc.unitCompatible === false
                    ? 'Không tương thích đơn vị'
                    : formatDeltaValue(nc.delta, nc.measuredUnit ?? '')}
                  {' '}({nc.status})
                </Text>
              </View>
            ))}
            <Text testID="wf-meal-tolerance-disclaimer" style={styles.disclaimerText}>
              {targetComp.toleranceRuleStatus === 'NO_APPROVED_TOLERANCE'
                ? 'Chưa có ngưỡng đánh giá đạt/không đạt được phê duyệt — hệ thống chỉ hiển thị chênh lệch, không kết luận "đạt target".'
                : `Trạng thái đánh giá: ${targetComp.overallStatus ?? 'UNKNOWN'}`}
            </Text>
          </>
        )}
      </View>

      {/* Day / Item Findings */}
      {dayFindings.length > 0 ? (
        <View testID="wf-meal-day-findings" style={styles.findingsBox}>
          <Text style={styles.label}>Cảnh báo & mục cần kiểm tra ({dayFindings.length})</Text>
          {dayFindings.map((f, idx) => (
            <View key={`${f.reasonCode}-${idx}`} style={styles.findingItem}>
              <Text style={styles.findingHeader}>
                [{f.severity}] {f.reasonCode}
                {f.mealSlot ? ` · ${f.mealSlot}` : ''}
                {f.itemId ? ` · ${f.itemId.slice(0, 8)}` : ''}
              </Text>
              <Text style={styles.caption}>{f.message}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Meal summaries */}
      {mealsList.map((meal) => (
        <View key={meal.mealSlot} style={styles.mealHeaderBox}>
          <Text style={styles.label}>
            Bữa {meal.mealSlot}{meal.title && meal.title !== meal.mealSlot ? ` — ${meal.title}` : ''}
          </Text>
          {meal.totalsComplete && meal.totals ? (
            <Text style={styles.caption}>
              Tổng bữa: {meal.totals.energyKcal} kcal · P {meal.totals.proteinG}g · C {meal.totals.carbohydrateG}g · F {meal.totals.fatG}g
            </Text>
          ) : (
            <Text style={styles.warningText}>
              Tổng bữa: Chưa đủ dữ liệu để tính (không tự thay bằng 0).
            </Text>
          )}
        </View>
      ))}

      {/* Editable food items */}
      {rows.map((row, idx) => (
        <View key={row.itemId} testID={`wf-meal-item-${row.itemId}`} style={styles.itemCard}>
          <View style={styles.itemHeader}>
            <Text style={styles.label}>
              [{row.mealSlot}] Món {idx + 1}: {row.catalogFoodName || row.foodNameQuery || 'Chưa rõ tên'}
            </Text>
            <Pressable
              testID={`wf-meal-remove-${row.itemId}`}
              accessibilityRole="button"
              onPress={() => handleRemoveRow(row.itemId)}
              style={styles.removeBtn}
            >
              <Text style={styles.removeText}>Xóa</Text>
            </Pressable>
          </View>

          <View style={styles.badgeRow}>
            <Text
              style={[
                styles.miniBadge,
                row.resolutionStatus === 'COMPUTED' ? styles.badgeOk : styles.badgeWarn,
              ]}
            >
              {row.resolutionStatus === 'CUSTOM_REFERENCE' ? 'Món đề xuất · Ngoài danh mục' : `Food DB: ${row.resolutionStatus ?? 'CHƯA ĐỐI CHIẾU'}`}
            </Text>
            {row.allergenVerificationStatus ? (
              <Text
                style={[
                  styles.miniBadge,
                  row.allergenVerificationStatus === 'CONFLICT_DETECTED'
                    ? styles.badgeError
                    : row.allergenVerificationStatus === 'UNVERIFIED'
                      ? styles.badgeWarn
                      : styles.badgeOk,
                ]}
              >
                Dị ứng: {row.allergenVerificationStatus}
              </Text>
            ) : null}
            {row.restrictionVerificationStatus ? (
              <Text
                style={[
                  styles.miniBadge,
                  row.restrictionVerificationStatus === 'CONFLICT_DETECTED'
                    ? styles.badgeError
                    : row.restrictionVerificationStatus === 'UNVERIFIED'
                      ? styles.badgeWarn
                      : styles.badgeOk,
                ]}
              >
                Hạn chế: {row.restrictionVerificationStatus}
              </Text>
            ) : null}
          </View>

          {row.computedNutrients ? (
            <Text style={styles.caption}>
              Dinh dưỡng món: {row.computedNutrients.energyKcal} kcal · P {row.computedNutrients.proteinG}g · C {row.computedNutrients.carbohydrateG}g · F {row.computedNutrients.fatG}g
              {row.computedGrams != null ? ` (${row.computedGrams}g)` : ''}
            </Text>
          ) : (
            <Text style={styles.warningText}>
              {row.resolutionStatus === 'CUSTOM_REFERENCE' ? 'Chưa có số liệu dinh dưỡng đã đối chiếu cho món này.'
                : `Dinh dưỡng món: Chưa tính được (${row.missingNutrients.length > 0 ? row.missingNutrients.join(', ') : row.resolutionStatus ?? 'chờ tính lại'}).`}
            </Text>
          )}

          {/* Ambiguous food candidates from backend */}
          {row.resolutionStatus === 'AMBIGUOUS_FOOD_MATCH' && row.candidateOptions.length > 0 ? (
            <View testID={`wf-meal-candidates-${row.itemId}`} style={styles.candidateBox}>
              <Text style={styles.captionStrong}>Chọn thực phẩm khớp từ Food DB:</Text>
              <View style={styles.pillRow}>
                {row.candidateOptions.map((cand) => {
                  const selected = row.catalogFoodId === cand.catalogFoodId;
                  return (
                    <Pressable
                      key={cand.catalogFoodId}
                      testID={`wf-meal-cand-${row.itemId}-${cand.catalogFoodId}`}
                      accessibilityRole="button"
                      onPress={() => handleSelectCandidate(row.itemId, cand)}
                      style={[styles.pill, selected && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, selected && styles.pillTextActive]}>
                        {cand.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <Text style={styles.caption}>Tên thực phẩm tìm trong Food DB</Text>
          <TextInput
            testID={`wf-meal-query-${row.itemId}`}
            accessibilityLabel={`Tên thực phẩm ${idx + 1}`}
            value={row.foodNameQuery}
            onChangeText={(v) =>
              updateRow(row.itemId, {
                foodNameQuery: v,
                catalogFoodId: null,
                catalogFoodName: null,
              })
            }
            placeholder="Nhập tên thực phẩm..."
            placeholderTextColor={palette.textSecondary}
            style={styles.input}
          />

          <View style={styles.rowGrid}>
            <View style={styles.gridCol}>
              <Text style={styles.caption}>Số lượng</Text>
              <TextInput
                testID={`wf-meal-qty-${row.itemId}`}
                accessibilityLabel={`Số lượng món ${idx + 1}`}
                value={row.quantity}
                onChangeText={(v) => updateRow(row.itemId, { quantity: v })}
                keyboardType="numeric"
                style={styles.input}
              />
            </View>
            <View style={styles.gridCol}>
              <Text style={styles.caption}>Đơn vị</Text>
              <View style={styles.pillRow}>
                {BASES.map((b) => (
                  <Pressable
                    key={b}
                    testID={`wf-meal-basis-${row.itemId}-${b}`}
                    accessibilityRole="button"
                    onPress={() => updateRow(row.itemId, { basis: b })}
                    style={[styles.pill, row.basis === b && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, row.basis === b && styles.pillTextActive]}>{b}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>

          {row.basis !== 'GRAM' ? (
            <View style={{ gap: 4 }}>
              <Text style={styles.caption}>Khẩu phần (portionLabel)</Text>
              {row.availablePortions.length > 0 ? (
                <View style={styles.pillRow}>
                  {row.availablePortions.map((p) => (
                    <Pressable
                      key={p.label}
                      accessibilityRole="button"
                      onPress={() => updateRow(row.itemId, { portionLabel: p.label })}
                      style={[styles.pill, row.portionLabel === p.label && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, row.portionLabel === p.label && styles.pillTextActive]}>
                        {p.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <TextInput
                testID={`wf-meal-portion-${row.itemId}`}
                value={row.portionLabel}
                onChangeText={(v) => updateRow(row.itemId, { portionLabel: v })}
                placeholder="Ví dụ: cup, piece, serving..."
                placeholderTextColor={palette.textSecondary}
                style={styles.input}
              />
            </View>
          ) : null}

          <Text style={styles.caption}>Trạng thái sống/chín</Text>
          <View style={styles.pillRow}>
            {PREP_STATES.map((ps) => (
              <Pressable
                key={ps}
                testID={`wf-meal-prep-${row.itemId}-${ps}`}
                accessibilityRole="button"
                onPress={() => updateRow(row.itemId, { preparationState: ps })}
                style={[styles.pill, row.preparationState === ps && styles.pillActive]}
              >
                <Text style={[styles.pillText, row.preparationState === ps && styles.pillTextActive]}>{ps}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      {/* Add new food item */}
      <View style={styles.subBox}>
        <Text style={styles.label}>Thêm món vào ngày {selectedDayKey}</Text>
        <View style={styles.pillRow}>
          {MEAL_SLOTS.map((slot) => (
            <Pressable
              key={slot}
              accessibilityRole="button"
              onPress={() => setNewMealSlot(slot)}
              style={[styles.pill, newMealSlot === slot && styles.pillActive]}
            >
              <Text style={[styles.pillText, newMealSlot === slot && styles.pillTextActive]}>{slot}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          testID="wf-meal-add-query"
          value={newFoodQuery}
          onChangeText={setNewFoodQuery}
          placeholder="Tên thực phẩm (đối chiếu Food DB)"
          placeholderTextColor={palette.textSecondary}
          style={styles.input}
        />
        <View style={styles.rowGrid}>
          <View style={styles.gridCol}>
            <TextInput
              testID="wf-meal-add-qty"
              value={newQuantity}
              onChangeText={setNewQuantity}
              keyboardType="numeric"
              placeholder="Số lượng"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />
          </View>
          <View style={styles.gridCol}>
            <View style={styles.pillRow}>
              {BASES.map((b) => (
                <Pressable
                  key={b}
                  accessibilityRole="button"
                  onPress={() => setNewBasis(b)}
                  style={[styles.pill, newBasis === b && styles.pillActive]}
                >
                  <Text style={[styles.pillText, newBasis === b && styles.pillTextActive]}>{b}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
        {newBasis !== 'GRAM' ? (
          <TextInput
            value={newPortionLabel}
            onChangeText={setNewPortionLabel}
            placeholder="Khẩu phần (portionLabel)"
            placeholderTextColor={palette.textSecondary}
            style={styles.input}
          />
        ) : null}
        <View style={styles.pillRow}>
          {PREP_STATES.map((ps) => (
            <Pressable
              key={ps}
              accessibilityRole="button"
              onPress={() => setNewPrepState(ps)}
              style={[styles.pill, newPrepState === ps && styles.pillActive]}
            >
              <Text style={[styles.pillText, newPrepState === ps && styles.pillTextActive]}>{ps}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          testID="wf-meal-add-btn"
          accessibilityRole="button"
          onPress={handleAddFoodItem}
          style={styles.secondaryBtn}
        >
          <Text style={styles.secondaryBtnText}>+ Thêm món vào bữa</Text>
        </Pressable>
        {pendingAdds.length > 0 ? (
          <Text style={styles.caption}>Đang chờ lưu: {pendingAdds.length} món mới.</Text>
        ) : null}
      </View>

      {/* Day notes */}
      <View style={{ gap: 4 }}>
        <Text style={styles.caption}>Ghi chú ngày</Text>
        <TextInput
          testID="wf-meal-day-notes"
          value={notes}
          onChangeText={(v) => { setNotes(v); markDirty(); }}
          placeholder="Ghi chú cho ngày này..."
          placeholderTextColor={palette.textSecondary}
          style={styles.input}
        />
      </View>

      {localError ? <Text testID="wf-meal-local-error" style={styles.errorText}>{localError}</Text> : null}

      {mealPlanValidationPending ? (
        <Text testID="wf-meal-reval-required" style={styles.warningText}>
          Phép tính dinh dưỡng & kiểm chứng cũ đã mất hiệu lực sau khi chỉnh sửa. Bấm &quot;Tính & kiểm chứng lại&quot; để cập nhật từ Food DB.
        </Text>
      ) : null}

      <View style={styles.actionRow}>
        <Pressable
          testID="wf-meal-save-patch-btn"
          accessibilityRole="button"
          disabled={submitting}
          onPress={handleSave}
          style={[styles.primaryBtn, submitting && styles.btnDisabled]}
        >
          <Text style={styles.primaryBtnText}>Lưu chỉnh sửa nháp</Text>
        </Pressable>
        <Pressable
          testID="wf-meal-revalidate-btn"
          accessibilityRole="button"
          disabled={submitting}
          onPress={onRevalidate}
          style={[styles.secondaryBtn, submitting && styles.btnDisabled]}
        >
          <Text style={styles.secondaryBtnText}>Tính & kiểm chứng lại</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    padding: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.label,
    color: palette.textPrimary,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  badge: {
    ...typography.caption,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  miniBadge: {
    fontSize: 11,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  badgeOk: {
    backgroundColor: palette.surfaceSubtle,
    color: palette.primary,
  },
  badgeWarn: {
    backgroundColor: palette.surfaceSubtle,
    color: palette.warningText ?? palette.textPrimary,
  },
  badgeError: {
    backgroundColor: palette.surfaceSubtle,
    color: palette.dangerText,
  },
  subBox: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  findingsBox: {
    borderWidth: 1,
    borderColor: palette.warningText ?? palette.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  findingItem: {
    gap: 2,
  },
  findingHeader: {
    ...typography.caption,
    fontWeight: '600',
    color: palette.textPrimary,
  },
  mealHeaderBox: {
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: palette.surfaceSubtle,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  removeBtn: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  removeText: {
    ...typography.caption,
    color: palette.dangerText,
  },
  candidateBox: {
    gap: 4,
    padding: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: palette.surface,
  },
  targetRow: {
    gap: 2,
    paddingVertical: 2,
  },
  label: {
    ...typography.label,
    color: palette.textPrimary,
  },
  bodyText: {
    ...typography.body,
    color: palette.textPrimary,
  },
  caption: {
    ...typography.caption,
    color: palette.textSecondary,
  },
  captionStrong: {
    ...typography.caption,
    fontWeight: '600',
    color: palette.textPrimary,
  },
  warningText: {
    ...typography.caption,
    color: palette.warningText ?? palette.textPrimary,
  },
  errorText: {
    ...typography.caption,
    color: palette.dangerText,
  },
  disclaimerText: {
    ...typography.caption,
    color: palette.textSecondary,
    fontStyle: 'italic',
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    ...typography.body,
    color: palette.textPrimary,
    backgroundColor: palette.surface,
  },
  rowGrid: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'center',
  },
  gridCol: {
    flex: 1,
    gap: 4,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  pill: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    backgroundColor: palette.surface,
  },
  pillActive: {
    borderColor: palette.primary,
    backgroundColor: palette.primary,
  },
  pillText: {
    ...typography.caption,
    color: palette.textPrimary,
  },
  pillTextActive: {
    color: palette.textOnPrimary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  primaryBtn: {
    backgroundColor: palette.primary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primaryBtnText: {
    ...typography.label,
    color: palette.textOnPrimary,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: palette.primary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    alignSelf: 'flex-start',
  },
  secondaryBtnText: {
    ...typography.label,
    color: palette.primary,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
