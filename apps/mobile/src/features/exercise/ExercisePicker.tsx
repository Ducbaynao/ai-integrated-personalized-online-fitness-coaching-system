import { Pressable, Text, View } from '@/design-system/surfaces';
import {AppIcon} from '@/design-system/components/AppIcon';
import {PlannerButton,s as ui} from '../daily-diary/components/PlannerUi';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import React, { useMemo } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { AppButton } from '@/design-system/components/AppButton';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { ExerciseSummary } from '@/types/exercise';
import { ExerciseCatalogContent, rememberExercise } from './components/ExerciseCatalogContent';
import { ExerciseListItem } from './components/ExerciseListItem';

export interface ExercisePickerProps {
  selectedExercise: ExerciseSummary | null;
  onSelectionChange: (exercise: ExerciseSummary) => void;
  onConfirm: (exercise: ExerciseSummary) => void;
  onCancel: () => void;
  excludedExerciseIds?: readonly string[];
  instantSelect?: boolean;
  onConfirmMany?: (items: ExerciseSummary[])=>void;
  planner?:{date:string;name:string};
  onManual?: ()=>void;
}

export function ExercisePicker({
  selectedExercise,
  onSelectionChange,
  onConfirm,
  onCancel,
  excludedExerciseIds = [],
  instantSelect = false, onConfirmMany, onManual, planner,
}: ExercisePickerProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = getSemanticColors(isDark);
  const excludedIds = useMemo(() => new Set(excludedExerciseIds), [excludedExerciseIds]);
  const selectedIsExcluded = selectedExercise ? excludedIds.has(selectedExercise.id) : false;

  const [chosen,setChosen] = React.useState<ExerciseSummary[]>([]);
  const selection = chosen.filter(item=>!excludedIds.has(item.id));
  const selectExercise = (exercise: ExerciseSummary) => {
    if (excludedIds.has(exercise.id)) return;
    rememberExercise(exercise);
    if (onConfirmMany) {
      setChosen(items=>items.some(item=>item.id===exercise.id) ?
        items.filter(item=>item.id!==exercise.id) : [...items,exercise]);
      return;
    }
    if (instantSelect) {
      AccessibilityInfo.announceForAccessibility(`Đã chọn ${exercise.name}`);
      onConfirm(exercise);
      return;
    }
    if (exercise.id === selectedExercise?.id) return;
    onSelectionChange(exercise);
    AccessibilityInfo.announceForAccessibility(`Đã chọn ${exercise.name}`);
  };

  const submitted=React.useRef(false);
  const header=planner && onConfirmMany ? <>
    <View style={ui.row}>
      <Text accessibilityRole="header" style={ui.headTitle}>Thư viện bài tập</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại lịch ngày" onPress={onCancel} style={ui.icon}>
        <AppIcon name="close" color={c.dim} size={22}/>
      </Pressable>
    </View>
    <View style={ui.row}>
      <Text style={[ui.secondary,ui.grow]} numberOfLines={2}>Ngày {planner.date} · {planner.name}</Text>
      {onManual && <Pressable accessibilityRole="button" accessibilityState={{disabled:!!selection.length}}
        disabled={!!selection.length} onPress={onManual} style={ui.icon}>
        <Text style={[ui.status,{color:selection.length?c.dim:c.violet}]}>Nhập thủ công</Text>
      </Pressable>}
    </View>
  </>:undefined;
  const renderActions = ({ interactionDisabled }: { interactionDisabled: boolean }) => {
    if (onConfirmMany && planner) return <View style={[styles.actions,{borderColor:c.line}]}>
      <PlannerButton label={'Thêm '+selection.length+' bài vào ngày '+planner.date} testID="confirm-many"
        disabled={!selection.length} onPress={()=>{
          if(!selection.length || submitted.current)return;
          submitted.current=true;
          onConfirmMany(selection);
        }}/>
    </View>;
    if (onConfirmMany) return <View style={[styles.actions,styles.buttons,{backgroundColor:colors.surface,borderColor:colors.border}]}>
      {onManual && <AppButton label="Nhập tay" variant="secondary" onPress={onManual} disabled={!!selection.length}/>}
      <AppButton label={'Thêm ('+selection.length+')'} testID="confirm-many" style={styles.button}
        disabled={!selection.length} onPress={()=>onConfirmMany(selection)}/>
    </View>;
    const canConfirm = selectedExercise !== null && !selectedIsExcluded && !interactionDisabled;
    return (
      <View testID="exercise-picker-actions" style={[styles.actions, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {selectedExercise ? <View style={styles.selectionSummary} accessibilityLiveRegion="polite">
          <Text
            numberOfLines={1}
            testID="exercise-picker-selection-summary"
            style={[styles.selectionValue, { color: selectedIsExcluded ? colors.warningText : colors.textPrimary }]}>
            {selectedIsExcluded
              ? 'Bài tập này đã được thêm'
              : selectedExercise.name}
          </Text>
        </View> : null}
        <View style={styles.buttons}>
          <AppButton
            label="Dùng bài này"
            icon="check"
            testID="confirm-exercise-picker"
            accessibilityLabel="Xác nhận bài tập đã chọn"
            accessibilityHint="Trả bài tập đã chọn về màn hình tạo kế hoạch"
            disabled={!canConfirm}
            onPress={() => {
              if (canConfirm && selectedExercise) onConfirm(selectedExercise);
            }}
            style={styles.button} />
        </View>
      </View>
    );
  };

  return (
    <ExerciseCatalogContent
      plannerHeader={header}
      title="Chọn bài tập"
      backLabel={instantSelect ? 'Quay lại' : 'Hủy chọn bài tập'}
      headerMode="compact-inline"
      onBack={() => onCancel()}
      listExtraData={{ chosen, selectedExerciseId: selectedExercise?.id, excludedExerciseIds }}
      bottomContent={instantSelect ? undefined : renderActions}
      renderExercise={(exercise, rowIsDark) => {
        const excluded = excludedIds.has(exercise.id);
        return (
          <ExerciseListItem
            exercise={exercise} order={selection.findIndex(item=>item.id===exercise.id)+1}
            isDark={rowIsDark}
            mode={onConfirmMany?'multi-select':'single-select'}
            selected={onConfirmMany ? selection.some(item=>item.id===exercise.id) : exercise.id === selectedExercise?.id}
            disabled={excluded}
            onPress={() => selectExercise(exercise)}
          />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  row:{minHeight:56,paddingVertical:5,borderBottomWidth:1,borderColor:c.line},
  tile:{width:36,height:36,alignItems:'center',justifyContent:'center',backgroundColor:c.soft,borderRadius:12},
  circle:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.soft},
  actions: {
    borderTopWidth: 1,
    paddingHorizontal: layout.mobileScreenPadding,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  selectionSummary: { gap: spacing.xxs },
  selectionLabel: { ...typography.caption },
  selectionValue: { ...typography.label },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  button: { flexGrow: 1, flexBasis: '45%', minWidth: layout.minimumTouchTarget },
});
