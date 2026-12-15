import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/design-system/components/AppButton';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { ExercisePicker } from '@/features/exercise/ExercisePicker';
import { exerciseApi } from '@/services/exerciseApi';
import { createCommandKey } from '@/services/coachingApi';
import { formatRecordedScheduleTime, plannedWorkoutStatusLabels } from '@/features/workout-schedule/scheduleDisplay';
import {
  workoutExecutionErrorMessage,
  workoutExecutionStatusLabels,
} from '@/features/workout-execution/workoutExecutionMessages';
import type { ExerciseSummary } from '@/types/exercise';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import type {
  ActualSetInput,
  WorkoutBaselinePreviewExercise,
  WorkoutExecutionSummary,
} from '@/types/workoutExecution';
import { useDiaryScope } from '../useDiaryScope';
import {
  useLogUnplannedWorkoutMutation,
  useOccurrenceBaselinePreview,
  useQuickCompleteWorkoutMutation,
  useSkipOccurrenceMutation,
} from '../dailyDiaryQueries';

type Props = {
  dateKey: string;
  todayKey: string;
  studentId: string;
  timezone: string;
  userTimezone?: string | null;
  plannedOccurrences: PlannedWorkoutOccurrence[];
  actualExecutions: WorkoutExecutionSummary[];
  onOpenOccurrence: (occurrenceId: string) => void;
  onOpenExecution: (executionId: string) => void;
  onOpenWorkoutPlans: () => void;
};

type DraftExerciseRow = {
  key: string;
  sourcePrescriptionId: string | null;
  prescribedName: string | null;
  exerciseId: string | null;
  variationId: string | null;
  exerciseName: string | null;
  substitutionReason: string;
  metricMode: 'REPS' | 'DURATION';
  setsCountText: string;
  primaryValueText: string;
  loadKgText: string;
};

type RangeOverrideMap = Record<string, { repsText: string; loadKgText: string }>;

function parseOptionalInt(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 0) return undefined;
  return num;
}

function parseOptionalDecimal(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const num = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return undefined;
  return num;
}

function buildBaselineRow(ex: WorkoutBaselinePreviewExercise): DraftExerciseRow {
  const pres = ex.variationPresentation;
  const displayName =
    [pres?.exerciseName, pres?.variationName].filter(Boolean).join(' · ') || 'Bài tập trong kế hoạch';
  const isDuration = ex.durationSeconds !== null && ex.durationSeconds !== undefined;
  const exactReps =
    ex.targetRepsMin !== null && ex.targetRepsMax !== null && ex.targetRepsMin === ex.targetRepsMax
      ? String(ex.targetRepsMin)
      : '';
  return {
    key: `rx-${ex.sourcePrescriptionId}`,
    sourcePrescriptionId: ex.sourcePrescriptionId,
    prescribedName: displayName,
    exerciseId: pres?.exerciseId ?? null,
    variationId: ex.variationId,
    exerciseName: displayName,
    substitutionReason: '',
    metricMode: isDuration ? 'DURATION' : 'REPS',
    setsCountText: String(ex.targetSets || 1),
    primaryValueText: isDuration ? String(ex.durationSeconds ?? '') : exactReps,
    loadKgText: ex.targetLoad !== null && ex.targetLoad !== undefined ? String(ex.targetLoad) : '',
  };
}

function buildEmptyFreeRow(seed: number): DraftExerciseRow {
  return {
    key: `free-${seed}`,
    sourcePrescriptionId: null,
    prescribedName: null,
    exerciseId: null,
    variationId: null,
    exerciseName: null,
    substitutionReason: '',
    metricMode: 'REPS',
    setsCountText: '3',
    primaryValueText: '',
    loadKgText: '',
  };
}

function hasAmbiguousRangeOrUnknownLoad(ex: WorkoutBaselinePreviewExercise): boolean {
  const hasRangeReps =
    (ex.targetRepsMin !== null || ex.targetRepsMax !== null) &&
    ex.targetRepsMin !== ex.targetRepsMax;
  const isDurationOnly = ex.durationSeconds !== null && ex.durationSeconds !== undefined;
  const hasUnknownLoad = !isDurationOnly && ex.targetLoad === null;
  return hasRangeReps || hasUnknownLoad;
}

function formatPrescriptionSummary(ex: WorkoutBaselinePreviewExercise): string {
  const parts: string[] = [`${ex.targetSets} hiệp`];
  if (ex.targetRepsMin !== null || ex.targetRepsMax !== null) {
    if (ex.targetRepsMin === ex.targetRepsMax && ex.targetRepsMin !== null) {
      parts.push(`${ex.targetRepsMin} lần`);
    } else {
      parts.push(`${ex.targetRepsMin ?? '—'}–${ex.targetRepsMax ?? '—'} lần`);
    }
  }
  if (ex.durationSeconds !== null) {
    parts.push(`${ex.durationSeconds} giây/lượt`);
  }
  if (ex.targetLoad !== null) {
    const unit = ex.loadUnit?.symbol || ex.loadUnit?.code || 'kg';
    parts.push(`${ex.targetLoad} ${unit}`);
  } else if (ex.durationSeconds === null) {
    parts.push('tải chưa chốt');
  }
  return parts.join(' · ');
}

export function DayWorkoutLogger({
  dateKey,
  todayKey,
  studentId,
  timezone,
  plannedOccurrences,
  actualExecutions,
  onOpenOccurrence,
  onOpenExecution,
  onOpenWorkoutPlans,
}: Props) {
  const isLive = useDiaryScope(studentId + ':' + dateKey + ':' + timezone);
  const submitLock = useRef(false);
  const isFutureDay = Boolean(dateKey && todayKey && dateKey > todayKey);
  const logUnplannedMutation = useLogUnplannedWorkoutMutation();
  const quickCompleteMutation = useQuickCompleteWorkoutMutation();
  const skipMutation = useSkipOccurrenceMutation();

  const [showFreeComposer, setShowFreeComposer] = useState(false);
  const [freeRows, setFreeRows] = useState<DraftExerciseRow[]>(() => [buildEmptyFreeRow(1)]);
  const [durationMinutesText, setDurationMinutesText] = useState('');
  const [freeNote, setFreeNote] = useState('');
  const [freeValidation, setFreeValidation] = useState<string | null>(null);
  const [freeSuccess, setFreeSuccess] = useState<string | null>(null);
  const freeRowCounterRef = useRef(2);
  const freeCommandRef = useRef<{ sig: string; key: string } | null>(null);

  const scheduledUnlogged = useMemo(
    () =>
      plannedOccurrences.filter(
        (occ) =>
          occ.status === 'SCHEDULED' &&
          !actualExecutions.some((exec) => exec.plannedWorkoutId === occ.occurrenceId)
      ),
    [plannedOccurrences, actualExecutions]
  );

  // Picker modal state shared by freeform logging and modified planned mode
  const [pickerTarget, setPickerTarget] = useState<{
    scope: 'FREE' | 'MODIFIED';
    rowKey: string | 'ADD_EXTRA';
    occurrenceId?: string;
  } | null>(null);
  const [pickerSelection, setPickerSelection] = useState<ExerciseSummary | null>(null);
  const [resolvingExercise, setResolvingExercise] = useState(false);

  // Per-occurrence quick flow state
  const [activeOccId, setActiveOccId] = useState<string | null>(
    () => scheduledUnlogged[0]?.occurrenceId ?? null
  );
  const [attendanceChoice, setAttendanceChoice] = useState<'DID_TRAIN' | 'SKIP' | null>(null);
  const [executionMode, setExecutionMode] = useState<'AS_PLANNED' | 'MODIFIED'>('AS_PLANNED');
  const [rangeOverrides, setRangeOverrides] = useState<RangeOverrideMap>({});
  const [modifiedRowsDraft, setModifiedRowsDraft] = useState<DraftExerciseRow[] | null>(null);
  const [modifiedNote, setModifiedNote] = useState('');
  const [planValidation, setPlanValidation] = useState<string | null>(null);
  const [planSuccess, setPlanSuccess] = useState<string | null>(null);
  const modRowCounterRef = useRef(1);
  const skipCommandRef = useRef<{ sig: string; key: string } | null>(null);
  const quickCommandRef = useRef<{ sig: string; key: string } | null>(null);

  const selectedOcc = useMemo(
    () => scheduledUnlogged.find((o) => o.occurrenceId === activeOccId) ?? null,
    [scheduledUnlogged, activeOccId]
  );
  const canQueryPreview = Boolean(
    selectedOcc &&
      attendanceChoice === 'DID_TRAIN' &&
      !isFutureDay &&
      selectedOcc.availableActions.includes('START')
  );
  const previewQuery = useOccurrenceBaselinePreview(
    studentId,
    selectedOcc?.occurrenceId ?? null,
    canQueryPreview
  );

  const modifiedRows = useMemo(
    () =>
      modifiedRowsDraft ??
      (previewQuery.data?.exercises ? previewQuery.data.exercises.map(buildBaselineRow) : []),
    [modifiedRowsDraft, previewQuery.data]
  );

  const updateModifiedRows = (updater: (prev: DraftExerciseRow[]) => DraftExerciseRow[]) => {
    setModifiedRowsDraft((prev) => {
      const base =
        prev ?? (previewQuery.data?.exercises ? previewQuery.data.exercises.map(buildBaselineRow) : []);
      return updater(base);
    });
  };

  const stableCommandKey = (
    ref: React.MutableRefObject<{ sig: string; key: string } | null>,
    sig: string
  ) => {
    if (ref.current && ref.current.sig === sig) {
      return ref.current.key;
    }
    const key = createCommandKey();
    ref.current = { sig, key };
    return key;
  };

  const handleConfirmPicker = async (selected: ExerciseSummary) => {
    if (!isLive() || submitLock.current) return;
    if (!pickerTarget) return;
    setResolvingExercise(true);
    try {
      const detail = await exerciseApi.getDetail(selected.id);
      if (!isLive()) return;
      const preferred =
        detail.variations.find((v) => v.defaultVariation) ?? detail.variations[0] ?? null;
      if (!preferred) {
        const msg = 'Bài tập này chưa có biến thể hợp lệ trong thư viện.';
        if (pickerTarget.scope === 'FREE') setFreeValidation(msg);
        else setPlanValidation(msg);
        return;
      }
      const label = [detail.name, preferred.name].filter(Boolean).join(' · ');
      if (pickerTarget.scope === 'FREE') {
        setFreeRows((prev) =>
          prev.map((row) =>
            row.key === pickerTarget.rowKey
              ? { ...row, exerciseId: detail.id, variationId: preferred.id, exerciseName: label }
              : row
          )
        );
        setFreeValidation(null);
      } else if (pickerTarget.rowKey === 'ADD_EXTRA') {
        const newKey = `extra-${modRowCounterRef.current++}`;
        updateModifiedRows((prev) => [
          ...prev,
          {
            key: newKey,
            sourcePrescriptionId: null,
            prescribedName: null,
            exerciseId: detail.id,
            variationId: preferred.id,
            exerciseName: label,
            substitutionReason: '',
            metricMode: 'REPS',
            setsCountText: '3',
            primaryValueText: '10',
            loadKgText: '',
          },
        ]);
        setPlanValidation(null);
      } else {
        updateModifiedRows((prev) =>
          prev.map((row) =>
            row.key === pickerTarget.rowKey
              ? {
                  ...row,
                  exerciseId: detail.id,
                  variationId: preferred.id,
                  exerciseName: label,
                  substitutionReason: row.sourcePrescriptionId ? 'Thay đổi theo thực tế ngày tập' : row.substitutionReason,
                }
              : row
          )
        );
        setPlanValidation(null);
      }
    } catch {
      if (!isLive()) return;
      const msg = 'Không thể tải biến thể bài tập từ thư viện. Vui lòng thử lại.';
      if (pickerTarget.scope === 'FREE') setFreeValidation(msg);
      else setPlanValidation(msg);
    } finally {
      if (isLive()) {
        setResolvingExercise(false);
        setPickerTarget(null);
        setPickerSelection(null);
      }
    }
  };

  const buildSetsForRow = (row: DraftExerciseRow): ActualSetInput[] | null => {
    const setsCount = parseOptionalInt(row.setsCountText);
    const primaryVal = parseOptionalInt(row.primaryValueText);
    const loadKg = parseOptionalDecimal(row.loadKgText);
    if (
      setsCount === undefined ||
      setsCount === null ||
      setsCount < 1 ||
      setsCount > 30 ||
      primaryVal === undefined ||
      loadKg === undefined
    ) {
      return null;
    }
    if (primaryVal === null && loadKg === null) {
      return null;
    }
    const sets: ActualSetInput[] = [];
    for (let i = 1; i <= setsCount; i += 1) {
      sets.push({
        setNumber: i,
        setType: 'WORKING',
        completionStatus: 'COMPLETED',
        repetitions: row.metricMode === 'REPS' ? primaryVal : null,
        durationSeconds: row.metricMode === 'DURATION' ? primaryVal : null,
        loadValue: loadKg,
        loadUnitCode: loadKg !== null ? 'KG' : null,
      });
    }
    return sets;
  };

  const handleSaveUnplanned = async () => {
    if (!isLive() || submitLock.current) return;
    if (isFutureDay || logUnplannedMutation.isPending) return;
    setFreeValidation(null);
    setFreeSuccess(null);

    const parsedDuration = parseOptionalInt(durationMinutesText);
    if (parsedDuration === undefined || (parsedDuration !== null && (parsedDuration < 1 || parsedDuration > 600))) {
      setFreeValidation('Thời lượng buổi tập phải là số nguyên từ 1 đến 600 phút.');
      return;
    }

    const activeRows = freeRows.filter(
      (r) =>
        r.variationId !== null ||
        r.primaryValueText.trim() !== '' ||
        r.loadKgText.trim() !== ''
    );
    if (activeRows.length === 0) {
      setFreeValidation('Hãy chọn ít nhất một bài tập và nhập kết quả thực tế trước khi lưu.');
      return;
    }

    const exercisesPayload: { exerciseVariationId: string; sets: ActualSetInput[] }[] = [];
    for (const row of activeRows) {
      if (!row.variationId) {
        setFreeValidation('Bạn đã nhập số liệu nhưng chưa chọn bài tập từ thư viện.');
        return;
      }
      const sets = buildSetsForRow(row);
      if (!sets) {
        setFreeValidation(
          `Hãy nhập số hiệp hợp lệ (1–30) và số lần hoặc giây thực tế cho bài "${row.exerciseName ?? 'đã chọn'}".`
        );
        return;
      }
      exercisesPayload.push({ exerciseVariationId: row.variationId, sets });
    }

    const payloadSignature = JSON.stringify({
      dateKey,
      timezone,
      parsedDuration,
      freeNote: freeNote.trim(),
      exercisesPayload,
    });
    const commandKey = stableCommandKey(freeCommandRef, payloadSignature);

    submitLock.current = true;
    try {
      await logUnplannedMutation.mutateAsync({
        _shouldContinue: isLive,
        commandKey,
        performedDate: dateKey,
        timezone,
        durationMinutes: parsedDuration,
        sessionNote: freeNote.trim() || null,
        exercises: exercisesPayload,
      });
      if (!isLive()) return;
      freeCommandRef.current = null;
      setShowFreeComposer(false);
      setFreeRows([buildEmptyFreeRow(freeRowCounterRef.current++)]);
      setDurationMinutesText('');
      setFreeNote('');
      setFreeSuccess('Đã lưu buổi tập tự do vào nhật ký thực tế.');
    } catch (error) {
      if (!isLive()) return;
      setFreeValidation(workoutExecutionErrorMessage(error));
    } finally { submitLock.current = false; }
  };

  const handleConfirmSkip = async (occ: PlannedWorkoutOccurrence) => {
    if (!isLive() || submitLock.current) return;
    if (skipMutation.isPending) return;
    setPlanValidation(null);
    setPlanSuccess(null);
    const commandKey = stableCommandKey(
      skipCommandRef,
      `${occ.occurrenceId}:${occ.occurrenceVersion}`
    );
    submitLock.current = true;
    try {
      await skipMutation.mutateAsync({
        _shouldContinue: isLive,
        occurrenceId: occ.occurrenceId,
        expectedOccurrenceVersion: occ.occurrenceVersion,
        commandKey,
      });
      if (!isLive()) return;
      skipCommandRef.current = null;
      setAttendanceChoice(null);
      setPlanSuccess('Đã ghi nhận nghỉ buổi tập dự kiến.');
    } catch (error) {
      if (!isLive()) return;
      setPlanValidation(workoutExecutionErrorMessage(error));
    } finally { submitLock.current = false; }
  };

  const handleConfirmAsPlanned = async (occ: PlannedWorkoutOccurrence) => {
    if (!isLive() || submitLock.current) return;
    const preview = previewQuery.data;
    if (!preview || quickCompleteMutation.isPending) return;
    setPlanValidation(null);
    setPlanSuccess(null);

    const overrides: {
      sourcePrescriptionId: string;
      actualExerciseVariationId: string;
      sets: ActualSetInput[];
    }[] = [];

    for (const ex of preview.exercises) {
      const ov = rangeOverrides[ex.sourcePrescriptionId];
      if (!ov) continue;
      const repsVal = parseOptionalInt(ov.repsText);
      const loadVal = parseOptionalDecimal(ov.loadKgText);
      if (repsVal === undefined || loadVal === undefined) {
        setPlanValidation('Số lần và mức tải phải là số không âm hợp lệ.');
        return;
      }
      if (repsVal === null && loadVal === null) continue;
      const exactReps =
        repsVal !== null
          ? repsVal
          : ex.targetRepsMin !== null && ex.targetRepsMin === ex.targetRepsMax
            ? ex.targetRepsMin
            : null;
      const effectiveLoad = loadVal !== null ? loadVal : ex.targetLoad;
      const sets: ActualSetInput[] = [];
      for (let i = 1; i <= ex.targetSets; i += 1) {
        sets.push({
          setNumber: i,
          setType: 'WORKING',
          completionStatus: 'COMPLETED',
          repetitions: exactReps,
          durationSeconds: ex.durationSeconds,
          loadValue: effectiveLoad,
          loadUnitCode: effectiveLoad !== null ? ex.loadUnit?.code || 'KG' : null,
        });
      }
      overrides.push({
        sourcePrescriptionId: ex.sourcePrescriptionId,
        actualExerciseVariationId: ex.variationId,
        sets,
      });
    }

    const sig = JSON.stringify({
      occ: occ.occurrenceId,
      v: occ.occurrenceVersion,
      mode: 'AS_PLANNED',
      overrides,
    });
    const commandKey = stableCommandKey(quickCommandRef, sig);
    submitLock.current = true;
    try {
      await quickCompleteMutation.mutateAsync({
        _shouldContinue: isLive,
        occurrenceId: occ.occurrenceId,
        input: {
          expectedOccurrenceVersion: occ.occurrenceVersion,
          commandKey,
          mode: 'AS_PLANNED',
          timezone,
          exercises: overrides.length > 0 ? overrides : undefined,
        },
      });
      if (!isLive()) return;
      quickCommandRef.current = null;
      setPlanSuccess('Đã xác nhận hoàn thành đúng kế hoạch.');
    } catch (error) {
      if (!isLive()) return;
      setPlanValidation(workoutExecutionErrorMessage(error));
    } finally { submitLock.current = false; }
  };

  const handleConfirmModified = async (occ: PlannedWorkoutOccurrence) => {
    if (!isLive() || submitLock.current) return;
    if (quickCompleteMutation.isPending) return;
    setPlanValidation(null);
    setPlanSuccess(null);

    if (modifiedRows.length === 0) {
      setPlanValidation('Cần giữ lại ít nhất một bài tập có kết quả thực tế.');
      return;
    }

    const payloadExercises: {
      sourcePrescriptionId?: string | null;
      actualExerciseVariationId?: string | null;
      substitutionReason?: string | null;
      sets: ActualSetInput[];
    }[] = [];

    for (const row of modifiedRows) {
      if (!row.variationId) {
        setPlanValidation('Vui lòng chọn bài tập hợp lệ từ thư viện.');
        return;
      }
      const sets = buildSetsForRow(row);
      if (!sets) {
        setPlanValidation(
          `Hãy nhập số hiệp (1–30) và số lần hoặc giây cho bài "${row.exerciseName ?? 'đã chọn'}".`
        );
        return;
      }
      payloadExercises.push({
        sourcePrescriptionId: row.sourcePrescriptionId,
        actualExerciseVariationId: row.variationId,
        substitutionReason: row.substitutionReason.trim() || null,
        sets,
      });
    }

    const sig = JSON.stringify({
      occ: occ.occurrenceId,
      v: occ.occurrenceVersion,
      mode: 'MODIFIED',
      modifiedNote: modifiedNote.trim(),
      payloadExercises,
    });
    const commandKey = stableCommandKey(quickCommandRef, sig);

    submitLock.current = true;
    try {
      await quickCompleteMutation.mutateAsync({
        _shouldContinue: isLive,
        occurrenceId: occ.occurrenceId,
        input: {
          expectedOccurrenceVersion: occ.occurrenceVersion,
          commandKey,
          mode: 'MODIFIED',
          timezone,
          sessionNote: modifiedNote.trim() || null,
          exercises: payloadExercises,
        },
      });
      if (!isLive()) return;
      quickCommandRef.current = null;
      setPlanSuccess('Đã lưu kết quả thực tế (giáo án gốc được giữ nguyên).');
    } catch (error) {
      if (!isLive()) return;
      setPlanValidation(workoutExecutionErrorMessage(error));
    } finally { submitLock.current = false; }
  };

  const renderFreeComposer = () => (
    <View testID="unplanned-workout-composer" style={styles.composerBox}>
      <Text style={styles.composerHeading}>Bạn đã tập gì?</Text>
      <Text style={styles.mutedText}>
        Chọn bài từ thư viện và ghi số liệu thực tế. Dữ liệu trống không tự biến thành số 0.
      </Text>

      <View style={styles.inlineInputs}>
        <View style={styles.fieldCol}>
          <Text style={styles.fieldLabel}>Thời lượng (phút, tùy chọn)</Text>
          <TextInput
            testID="unplanned-duration-input"
            value={durationMinutesText}
            onChangeText={setDurationMinutesText}
            placeholder="Ví dụ 45"
            placeholderTextColor="#9A95A8"
            keyboardType="number-pad"
            style={styles.textInput}
          />
        </View>
      </View>

      {freeRows.map((row, idx) => (
        <View key={row.key} style={styles.exerciseCard}>
          <View style={styles.rowHeader}>
            <Text style={styles.rowTitle}>Bài tập {idx + 1}</Text>
            {freeRows.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Xóa bài tập ${idx + 1}`}
                onPress={() =>
                  setFreeRows((prev) => prev.filter((item) => item.key !== row.key))
                }
              >
                <Text style={styles.removeText}>Xóa</Text>
              </Pressable>
            ) : null}
          </View>

          <AppButton
            testID={`unplanned-pick-exercise-${idx}`}
            label={row.exerciseName ?? 'Chọn bài tập từ thư viện'}
            variant={row.variationId ? 'secondary' : 'primary'}
            icon="exercise"
            onPress={() => {
              setPickerSelection(null);
              setPickerTarget({ scope: 'FREE', rowKey: row.key });
            }}
          />

          <View style={styles.modePills}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setFreeRows((prev) =>
                  prev.map((item) =>
                    item.key === row.key ? { ...item, metricMode: 'REPS' } : item
                  )
                )
              }
              style={[
                styles.modePill,
                row.metricMode === 'REPS' ? styles.modePillActive : null,
              ]}
            >
              <Text
                style={[
                  styles.modePillText,
                  row.metricMode === 'REPS' ? styles.modePillTextActive : null,
                ]}
              >
                Theo số lần
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setFreeRows((prev) =>
                  prev.map((item) =>
                    item.key === row.key ? { ...item, metricMode: 'DURATION' } : item
                  )
                )
              }
              style={[
                styles.modePill,
                row.metricMode === 'DURATION' ? styles.modePillActive : null,
              ]}
            >
              <Text
                style={[
                  styles.modePillText,
                  row.metricMode === 'DURATION' ? styles.modePillTextActive : null,
                ]}
              >
                Theo giây/lượt
              </Text>
            </Pressable>
          </View>

          <View style={styles.inlineInputs}>
            <View style={styles.fieldCol}>
              <Text style={styles.fieldLabel}>Số hiệp</Text>
              <TextInput
                testID={`unplanned-sets-${idx}`}
                value={row.setsCountText}
                onChangeText={(text) =>
                  setFreeRows((prev) =>
                    prev.map((item) =>
                      item.key === row.key ? { ...item, setsCountText: text } : item
                    )
                  )
                }
                keyboardType="number-pad"
                placeholder="3"
                placeholderTextColor="#9A95A8"
                style={styles.textInput}
              />
            </View>
            <View style={styles.fieldCol}>
              <Text style={styles.fieldLabel}>
                {row.metricMode === 'DURATION' ? 'Giây/lượt' : 'Lần/hiệp'}
              </Text>
              <TextInput
                testID={`unplanned-primary-${idx}`}
                value={row.primaryValueText}
                onChangeText={(text) =>
                  setFreeRows((prev) =>
                    prev.map((item) =>
                      item.key === row.key ? { ...item, primaryValueText: text } : item
                    )
                  )
                }
                keyboardType="number-pad"
                placeholder={row.metricMode === 'DURATION' ? '45' : '10'}
                placeholderTextColor="#9A95A8"
                style={styles.textInput}
              />
            </View>
            <View style={styles.fieldCol}>
              <Text style={styles.fieldLabel}>Tạ (kg, tùy chọn)</Text>
              <TextInput
                testID={`unplanned-load-${idx}`}
                value={row.loadKgText}
                onChangeText={(text) =>
                  setFreeRows((prev) =>
                    prev.map((item) =>
                      item.key === row.key ? { ...item, loadKgText: text } : item
                    )
                  )
                }
                keyboardType="decimal-pad"
                placeholder="Trống nếu không"
                placeholderTextColor="#9A95A8"
                style={styles.textInput}
              />
            </View>
          </View>
        </View>
      ))}

      <AppButton
        testID="unplanned-add-exercise"
        label="Thêm bài tập khác"
        variant="secondary"
        icon="plus"
        onPress={() =>
          setFreeRows((prev) => [...prev, buildEmptyFreeRow(freeRowCounterRef.current++)])
        }
      />

      <TextInput
        testID="unplanned-note-input"
        value={freeNote}
        onChangeText={setFreeNote}
        placeholder="Ghi chú buổi tập (tùy chọn)"
        placeholderTextColor="#9A95A8"
        style={styles.textInput}
      />

      {freeValidation ? (
        <Text testID="unplanned-validation-error" accessibilityRole="alert" style={styles.errorText}>
          {freeValidation}
        </Text>
      ) : null}

      <AppButton
        testID="unplanned-save-workout"
        label={logUnplannedMutation.isPending ? 'Đang lưu buổi tập...' : 'Lưu nhật ký tập luyện'}
        icon="check"
        loading={logUnplannedMutation.isPending}
        disabled={logUnplannedMutation.isPending}
        onPress={() => void handleSaveUnplanned()}
      />
    </View>
  );

  return (
    <View style={styles.container}>
      {actualExecutions.length > 0 ? (
        <View style={styles.listGap}>
          <Text style={styles.subHeading}>Buổi tập thực tế đã ghi</Text>
          {actualExecutions.map((exec) => (
            <View key={exec.executionId} testID={`day-actual-${exec.executionId}`} style={styles.actualCard}>
              <Text style={styles.cardHeading}>
                {workoutExecutionStatusLabels[exec.status] ?? exec.status}
              </Text>
              <Text style={styles.mutedText}>
                {exec.plannedWorkoutId ? 'Theo kế hoạch đã lưu' : 'Buổi tập tự do'}
              </Text>
              {exec.sessionNote ? <Text style={styles.mutedText}>{exec.sessionNote}</Text> : null}
              <Text style={styles.captionNote}>
                Bản ghi đã lưu giữ nguyên lịch sử thực tế, không tự thay đổi theo giáo án mới.
              </Text>
              <AppButton
                testID={`day-diary-execution-${exec.executionId}`}
                label="Xem kết quả buổi tập"
                variant="secondary"
                icon="history"
                onPress={() => onOpenExecution(exec.executionId)}
              />
            </View>
          ))}
        </View>
      ) : null}

      {scheduledUnlogged.length > 0 ? (
        <View style={styles.listGap}>
          {scheduledUnlogged.map((occ) => {
            const isSelected = activeOccId === occ.occurrenceId;
            const coachBlocked =
              occ.sessionSummary?.supervisionRequirement === 'COACH_REQUIRED' &&
              !occ.availableActions.includes('START');

            return (
              <View key={occ.occurrenceId} style={styles.plannedCard}>
                <Text style={styles.cardHeading}>
                  {occ.sessionSummary?.name || occ.planSummary?.planName || 'Buổi tập theo kế hoạch'}
                </Text>
                <Text style={styles.mutedText}>
                  {plannedWorkoutStatusLabels[occ.status]} ·{' '}
                  {formatRecordedScheduleTime(occ.plannedStartAt, occ.timezone) ?? 'Chưa rõ giờ dự kiến'}
                </Text>

                {isFutureDay ? (
                  <Text style={styles.coachNote}>
                    Buổi tập thuộc ngày tương lai. Chưa thể ghi đã tập cho ngày chưa tới.
                  </Text>
                ) : (
                  <>
                    <Text style={styles.questionText}>Bạn có tập buổi này không?</Text>
                    <View style={styles.choiceRow}>
                      <AppButton
                        testID={`day-workout-did-train-${occ.occurrenceId}`}
                        label="Có tập"
                        icon="check"
                        variant={isSelected && attendanceChoice === 'DID_TRAIN' ? 'primary' : 'secondary'}
                        onPress={() => {
                          setActiveOccId(occ.occurrenceId);
                          setAttendanceChoice('DID_TRAIN');
                          setPlanValidation(null);
                          setPlanSuccess(null);
                        }}
                      />
                      {occ.availableActions.includes('SKIP') ? (
                        <AppButton
                          testID={`day-workout-did-not-train-${occ.occurrenceId}`}
                          label="Không tập"
                          variant={isSelected && attendanceChoice === 'SKIP' ? 'primary' : 'secondary'}
                          onPress={() => {
                            setActiveOccId(occ.occurrenceId);
                            setAttendanceChoice('SKIP');
                            setPlanValidation(null);
                            setPlanSuccess(null);
                          }}
                        />
                      ) : null}
                    </View>

                    {isSelected && attendanceChoice === 'SKIP' ? (
                      <View style={styles.subPanel}>
                        <Text style={styles.mutedText}>
                          Xác nhận nghỉ buổi dự kiến này. Bạn vẫn có thể ghi nhật ký ăn uống bên dưới.
                        </Text>
                        <AppButton
                          testID={`day-workout-confirm-skip-${occ.occurrenceId}`}
                          label={skipMutation.isPending ? 'Đang cập nhật...' : 'Xác nhận không tập'}
                          loading={skipMutation.isPending}
                          disabled={skipMutation.isPending}
                          onPress={() => void handleConfirmSkip(occ)}
                        />
                      </View>
                    ) : null}

                    {isSelected && attendanceChoice === 'DID_TRAIN' ? (
                      coachBlocked ? (
                        <View testID="day-workout-coach-blocked" style={styles.subPanel}>
                          <Text style={styles.coachNote}>
                            Buổi tập này yêu cầu huấn luyện viên giám sát và cuộc hẹn đã xác nhận trước khi ghi hoàn thành.
                          </Text>
                        </View>
                      ) : !occ.availableActions.includes('START') ? (
                        <View style={styles.subPanel}>
                          <Text style={styles.coachNote}>
                            Chưa thể xác nhận buổi tập từ trạng thái hiện tại. Mở chi tiết buổi dự kiến để kiểm tra.
                          </Text>
                        </View>
                      ) : previewQuery.isPending ? (
                        <View style={styles.inlineLoading}>
                          <ActivityIndicator size="small" color={colors.brand[600]} />
                          <Text style={styles.mutedText}>Đang tải danh sách bài trong kế hoạch...</Text>
                        </View>
                      ) : previewQuery.isError || !previewQuery.data ? (
                        <View style={styles.subPanel}>
                          <Text style={styles.errorText}>
                            {workoutExecutionErrorMessage(previewQuery.error)}
                          </Text>
                          <AppButton
                            label="Thử tải lại"
                            variant="secondary"
                            icon="refresh"
                            onPress={() => void previewQuery.refetch()}
                          />
                        </View>
                      ) : previewQuery.data.hasInProgressExecution ? (
                        <View style={styles.subPanel}>
                          <Text style={styles.coachNote}>
                            Bạn đang có một buổi tập khác đang thực hiện dở dang. Hãy kết thúc buổi đó trước.
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.subPanel}>
                          <View style={styles.modePills}>
                            <Pressable
                              testID="day-workout-mode-as-planned"
                              accessibilityRole="button"
                              onPress={() => {
                                setExecutionMode('AS_PLANNED');
                                setPlanValidation(null);
                              }}
                              style={[
                                styles.modePill,
                                executionMode === 'AS_PLANNED' ? styles.modePillActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.modePillText,
                                  executionMode === 'AS_PLANNED' ? styles.modePillTextActive : null,
                                ]}
                              >
                                Tập đúng kế hoạch
                              </Text>
                            </Pressable>
                            <Pressable
                              testID="day-workout-mode-modified"
                              accessibilityRole="button"
                              onPress={() => {
                                setExecutionMode('MODIFIED');
                                setPlanValidation(null);
                              }}
                              style={[
                                styles.modePill,
                                executionMode === 'MODIFIED' ? styles.modePillActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.modePillText,
                                  executionMode === 'MODIFIED' ? styles.modePillTextActive : null,
                                ]}
                              >
                                Tập khác kế hoạch
                              </Text>
                            </Pressable>
                          </View>

                          {executionMode === 'AS_PLANNED' ? (
                            <View style={styles.listGap}>
                              {previewQuery.data.exercises.map((ex, idx) => {
                                const presName =
                                  [
                                    ex.variationPresentation?.exerciseName,
                                    ex.variationPresentation?.variationName,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || `Bài ${idx + 1}`;
                                const ambiguous = hasAmbiguousRangeOrUnknownLoad(ex);
                                const ov = rangeOverrides[ex.sourcePrescriptionId] ?? {
                                  repsText: '',
                                  loadKgText: '',
                                };
                                return (
                                  <View key={ex.sourcePrescriptionId} style={styles.previewRow}>
                                    <Text style={styles.rowTitle}>
                                      {idx + 1}. {presName}
                                    </Text>
                                    <Text style={styles.mutedText}>{formatPrescriptionSummary(ex)}</Text>
                                    {ambiguous ? (
                                      <View style={styles.ambiguousBox}>
                                        <Text style={styles.captionNote}>
                                          Chỉ tiêu dạng khoảng hoặc chưa chốt mức tải sẽ không tự điền thành số. Nhập giá trị thực tế nếu muốn ghi cụ thể:
                                        </Text>
                                        <View style={styles.inlineInputs}>
                                          {ex.targetRepsMin !== ex.targetRepsMax ? (
                                            <View style={styles.fieldCol}>
                                              <Text style={styles.fieldLabel}>Số lần thực tế</Text>
                                              <TextInput
                                                testID={`as-planned-reps-${idx}`}
                                                value={ov.repsText}
                                                onChangeText={(text) =>
                                                  setRangeOverrides((prev) => ({
                                                    ...prev,
                                                    [ex.sourcePrescriptionId]: { ...ov, repsText: text },
                                                  }))
                                                }
                                                placeholder={`${ex.targetRepsMin ?? ''}–${ex.targetRepsMax ?? ''}`}
                                                placeholderTextColor="#9A95A8"
                                                keyboardType="number-pad"
                                                style={styles.textInput}
                                              />
                                            </View>
                                          ) : null}
                                          {ex.durationSeconds === null && ex.targetLoad === null ? (
                                            <View style={styles.fieldCol}>
                                              <Text style={styles.fieldLabel}>Tạ thực tế (kg)</Text>
                                              <TextInput
                                                testID={`as-planned-load-${idx}`}
                                                value={ov.loadKgText}
                                                onChangeText={(text) =>
                                                  setRangeOverrides((prev) => ({
                                                    ...prev,
                                                    [ex.sourcePrescriptionId]: { ...ov, loadKgText: text },
                                                  }))
                                                }
                                                placeholder="Để trống nếu chưa rõ"
                                                placeholderTextColor="#9A95A8"
                                                keyboardType="decimal-pad"
                                                style={styles.textInput}
                                              />
                                            </View>
                                          ) : null}
                                        </View>
                                      </View>
                                    ) : null}
                                  </View>
                                );
                              })}

                              <AppButton
                                testID="confirm-as-planned-button"
                                label={
                                  quickCompleteMutation.isPending
                                    ? 'Đang xác nhận...'
                                    : 'Xác nhận tập đúng kế hoạch'
                                }
                                icon="check"
                                loading={quickCompleteMutation.isPending}
                                disabled={quickCompleteMutation.isPending}
                                onPress={() => void handleConfirmAsPlanned(occ)}
                              />
                            </View>
                          ) : (
                            <View style={styles.listGap}>
                              <Text style={styles.captionNote}>
                                Sửa số liệu hoặc thay/thêm bài cho riêng hôm nay; giáo án gốc không bị thay đổi.
                              </Text>
                              {modifiedRows.map((row, idx) => (
                                <View key={row.key} style={styles.exerciseCard}>
                                  <View style={styles.rowHeader}>
                                    <Text style={styles.rowTitle}>
                                      {idx + 1}. {row.exerciseName ?? 'Bài tập'}
                                    </Text>
                                    <Pressable
                                      accessibilityRole="button"
                                      onPress={() =>
                                        updateModifiedRows((prev) =>
                                          prev.filter((item) => item.key !== row.key)
                                        )
                                      }
                                    >
                                      <Text style={styles.removeText}>Bỏ bài</Text>
                                    </Pressable>
                                  </View>
                                  <AppButton
                                    testID={`modified-swap-exercise-${idx}`}
                                    label="Thay bài từ thư viện"
                                    variant="secondary"
                                    icon="edit"
                                    onPress={() => {
                                      setPickerSelection(null);
                                      setPickerTarget({
                                        scope: 'MODIFIED',
                                        rowKey: row.key,
                                        occurrenceId: occ.occurrenceId,
                                      });
                                    }}
                                  />
                                  <View style={styles.inlineInputs}>
                                    <View style={styles.fieldCol}>
                                      <Text style={styles.fieldLabel}>Số hiệp</Text>
                                      <TextInput
                                        testID={`modified-sets-${idx}`}
                                        value={row.setsCountText}
                                        onChangeText={(text) =>
                                          updateModifiedRows((prev) =>
                                            prev.map((item) =>
                                              item.key === row.key
                                                ? { ...item, setsCountText: text }
                                                : item
                                            )
                                          )
                                        }
                                        keyboardType="number-pad"
                                        style={styles.textInput}
                                      />
                                    </View>
                                    <View style={styles.fieldCol}>
                                      <Text style={styles.fieldLabel}>
                                        {row.metricMode === 'DURATION' ? 'Giây/lượt' : 'Lần/hiệp'}
                                      </Text>
                                      <TextInput
                                        testID={`modified-primary-${idx}`}
                                        value={row.primaryValueText}
                                        onChangeText={(text) =>
                                          updateModifiedRows((prev) =>
                                            prev.map((item) =>
                                              item.key === row.key
                                                ? { ...item, primaryValueText: text }
                                                : item
                                            )
                                          )
                                        }
                                        keyboardType="number-pad"
                                        style={styles.textInput}
                                      />
                                    </View>
                                    <View style={styles.fieldCol}>
                                      <Text style={styles.fieldLabel}>Tạ (kg)</Text>
                                      <TextInput
                                        testID={`modified-load-${idx}`}
                                        value={row.loadKgText}
                                        onChangeText={(text) =>
                                          updateModifiedRows((prev) =>
                                            prev.map((item) =>
                                              item.key === row.key
                                                ? { ...item, loadKgText: text }
                                                : item
                                            )
                                          )
                                        }
                                        keyboardType="decimal-pad"
                                        style={styles.textInput}
                                      />
                                    </View>
                                  </View>
                                </View>
                              ))}

                              <AppButton
                                testID="modified-add-extra-exercise"
                                label="Thêm bài phát sinh"
                                variant="secondary"
                                icon="plus"
                                onPress={() => {
                                  setPickerSelection(null);
                                  setPickerTarget({
                                    scope: 'MODIFIED',
                                    rowKey: 'ADD_EXTRA',
                                    occurrenceId: occ.occurrenceId,
                                  });
                                }}
                              />

                              <TextInput
                                value={modifiedNote}
                                onChangeText={setModifiedNote}
                                placeholder="Ghi chú thay đổi buổi tập (tùy chọn)"
                                placeholderTextColor="#9A95A8"
                                style={styles.textInput}
                              />

                              <AppButton
                                testID="confirm-modified-button"
                                label={
                                  quickCompleteMutation.isPending
                                    ? 'Đang lưu kết quả...'
                                    : 'Lưu kết quả khác kế hoạch'
                                }
                                icon="check"
                                loading={quickCompleteMutation.isPending}
                                disabled={quickCompleteMutation.isPending}
                                onPress={() => void handleConfirmModified(occ)}
                              />
                            </View>
                          )}
                        </View>
                      )
                    ) : null}
                  </>
                )}

                <AppButton
                  testID={`day-diary-occurrence-${occ.occurrenceId}`}
                  label="Mở chi tiết buổi dự kiến"
                  variant="secondary"
                  icon="calendar"
                  onPress={() => onOpenOccurrence(occ.occurrenceId)}
                />
              </View>
            );
          })}
        </View>
      ) : plannedOccurrences.length === 0 ? (
        isFutureDay ? (
          <View testID="day-workout-future-notice" style={styles.infoBox}>
            <Text style={styles.mutedText}>
              Chưa thể ghi buổi tập đã hoàn thành cho ngày ở tương lai.
            </Text>
            <AppButton
              testID="day-diary-open-plans"
              label="Mở kế hoạch tập luyện"
              variant="secondary"
              icon="workout"
              onPress={onOpenWorkoutPlans}
            />
          </View>
        ) : (
          <View style={styles.listGap}>
            {renderFreeComposer()}
            <AppButton
              testID="day-diary-open-plans"
              label="Mở kế hoạch tập luyện"
              variant="secondary"
              icon="workout"
              onPress={onOpenWorkoutPlans}
            />
          </View>
        )
      ) : null}

      {plannedOccurrences.length > 0 && !isFutureDay && scheduledUnlogged.length === 0 ? (
        <View style={styles.listGap}>
          {!showFreeComposer ? (
            <AppButton
              testID="toggle-extra-unplanned-button"
              label="Ghi thêm buổi tập tự do trong ngày"
              variant="secondary"
              icon="plus"
              onPress={() => setShowFreeComposer(true)}
            />
          ) : (
            renderFreeComposer()
          )}
        </View>
      ) : null}

      {planValidation ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {planValidation}
        </Text>
      ) : null}
      {planSuccess || freeSuccess ? (
        <Text testID="day-workout-success-message" style={styles.successText}>
          {planSuccess || freeSuccess}
        </Text>
      ) : null}

      {pickerTarget ? (
        <Modal
          visible
          animationType="slide"
          onRequestClose={() => {
            if (!resolvingExercise) {
              setPickerTarget(null);
              setPickerSelection(null);
            }
          }}
        >
          <SafeAreaView style={styles.pickerScreen}>
            {resolvingExercise ? (
              <View style={styles.pickerLoading}>
                <ActivityIndicator size="large" color={colors.brand[600]} />
                <Text style={styles.mutedText}>Đang tải thông tin bài tập...</Text>
              </View>
            ) : (
              <ExercisePicker
                selectedExercise={pickerSelection}
                onSelectionChange={setPickerSelection}
                onConfirm={(selected) => void handleConfirmPicker(selected)}
                onCancel={() => {
                  setPickerTarget(null);
                  setPickerSelection(null);
                }}
              />
            )}
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  listGap: { gap: spacing.sm },
  subHeading: { ...typography.label, color: '#59458C' },
  cardHeading: { ...typography.label, color: '#25223A' },
  questionText: { ...typography.bodySmall, fontFamily: fontFamily.semiBold, fontWeight: '600', color: '#25223A' },
  plannedCard: {
    backgroundColor: colors.brand[50],
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  actualCard: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  infoBox: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  composerBox: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#E5DFFA',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  composerHeading: { ...typography.label, fontFamily: fontFamily.semiBold, fontWeight: '600', color: '#25223A' },
  exerciseCard: {
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: '#E8E6F0',
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowTitle: { ...typography.bodySmall, fontFamily: fontFamily.semiBold, fontWeight: '600', color: '#25223A', flex: 1 },
  removeText: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600', color: colors.danger[600] },
  inlineInputs: { flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' },
  fieldCol: { flex: 1, minWidth: 84, gap: 4 },
  fieldLabel: { ...typography.caption, color: '#5D5770' },
  textInput: {
    borderWidth: 1,
    borderColor: '#DDD9E8',
    borderRadius: 10,
    backgroundColor: colors.neutral[0],
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 40,
    ...typography.bodySmall,
    color: '#25223A',
  },
  modePills: { flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' },
  modePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 8,
    backgroundColor: '#EFEBF9',
  },
  modePillActive: { backgroundColor: colors.brand[600] },
  modePillText: { ...typography.caption, fontFamily: fontFamily.medium, fontWeight: '500', color: '#59458C' },
  modePillTextActive: { color: colors.neutral[0] },
  choiceRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  subPanel: {
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#E4DCF7',
    gap: spacing.sm,
  },
  previewRow: {
    backgroundColor: colors.neutral[0],
    borderRadius: 10,
    padding: spacing.sm,
    gap: 4,
  },
  ambiguousBox: {
    marginTop: 4,
    padding: spacing.xs,
    backgroundColor: '#FFF9F0',
    borderRadius: 8,
    gap: spacing.xs,
  },
  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  coachNote: { ...typography.caption, color: '#59458C' },
  captionNote: { ...typography.caption, color: '#777488' },
  mutedText: { ...typography.bodySmall, color: '#777488' },
  errorText: { ...typography.bodySmall, color: colors.danger[600] },
  successText: { ...typography.bodySmall, fontFamily: fontFamily.medium, fontWeight: '500', color: '#20744A' },
  pickerScreen: {
    flex: 1,
    backgroundColor: colors.neutral[50],
    maxWidth: layout.mobileContentMaxWidth,
    width: '100%',
    alignSelf: 'center',
  },
  pickerLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
});
