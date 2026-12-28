import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { MetricDefinition, RecordMeasurementRequest } from '@/types/measurement';
import { metricLabel, unitTypeLabel, valueFieldLabel } from '@/localization/progressLabels';

interface AddMeasurementModalProps {
  visible: boolean;
  metrics: MetricDefinition[];
  isSubmitting: boolean;
  isDark: boolean;
  onClose: () => void;
  onSubmit: (request: RecordMeasurementRequest) => Promise<void>;
}

export function AddMeasurementModal({
  visible,
  metrics,
  isSubmitting,
  isDark,
  onClose,
  onSubmit,
}: AddMeasurementModalProps) {
  const [selectedMetricCode, setSelectedMetricCode] = useState(metrics[0]?.code || 'WEIGHT');
  const [numericValue, setNumericValue] = useState('');
  const [textValue, setTextValue] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const themeColors = getSemanticColors(isDark);
  const live = useDiaryScope('add-measurement', visible);
  const submitting = useRef(false);
  const activeMetric = metrics.find(m => m.code === selectedMetricCode) || metrics[0];

  const handleMetricSelect = (code: string) => {
    setSelectedMetricCode(code);
    const m = metrics.find(item => item.code === code);
    setUnitCode(m?.defaultUnitCode ?? '');
    setValidationError(null);
  };

  const handleSubmit = async () => {
    if (!live() || submitting.current || isSubmitting) return;
    setValidationError(null);

    if (!activeMetric) {
      setValidationError('Vui lòng chọn chỉ số đo');
      return;
    }

    let parsedNumeric: number | undefined = undefined;
    if (activeMetric.valueType === 'NUMERIC') {
      if (!numericValue.trim()) {
        setValidationError('Vui lòng nhập giá trị số');
        return;
      }
      const val = /^[+-]?\d+(?:[.,]\d+)?$/.test(numericValue.trim()) ? Number(numericValue.trim().replace(',', '.')) : NaN;
      if (!Number.isFinite(val)) {
        setValidationError('Giá trị số không hợp lệ');
        return;
      }
      parsedNumeric = val;
    } else if (activeMetric.valueType === 'TEXT') {
      if (!textValue.trim()) {
        setValidationError('Vui lòng nhập giá trị chữ');
        return;
      }
    }

    submitting.current = true;
    try {
      await onSubmit({
        metricCode: activeMetric.code,
        numericValue: parsedNumeric,
        textValue: activeMetric.valueType === 'TEXT' ? textValue.trim() : undefined,
        unitCode: unitCode.trim() || activeMetric.defaultUnitCode || undefined,
        measuredAt: new Date().toISOString(),
        notes: notes.trim() || undefined,
      });

      if (!live()) return;
      setNumericValue('');
      setTextValue('');
      setNotes('');
      onClose();
    } catch {
      if (live()) setValidationError('Không thể lưu số đo');
    } finally { submitting.current = false; }
  };

  if (!visible) return null;
  const close = () => { if (!submitting.current && !isSubmitting && live()) onClose(); };
  return (
    <GymStarSheet title="Ghi nhận số đo mới" onClose={close}>
          <View style={styles.scroll}>
            <Text style={[styles.label, { color: themeColors.textSecondary }]}>Chỉ số: {activeMetric ? metricLabel(activeMetric.code, activeMetric.displayName) : 'Chưa chọn'}</Text>
            <ScrollView key={activeMetric?.code} horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
              {[...metrics].sort((a,b) => Number(b.code === activeMetric?.code) - Number(a.code === activeMetric?.code)).map(m => {
                const isSelected = m.code === (activeMetric?.code || selectedMetricCode);
                return (
                  <Pressable
                    key={m.code}
                    testID={`metric-chip-${m.code}`} accessibilityRole="radio" accessibilityLabel={metricLabel(m.code, m.displayName)} accessibilityState={{ selected: isSelected }}
                    onPress={() => handleMetricSelect(m.code)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected ? themeColors.primary : themeColors.surfaceSubtle,
                        borderColor: isSelected ? themeColors.primary : themeColors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.chipText,
                        { color: isSelected ? '#FFFFFF' : themeColors.textPrimary },
                      ]}>
                      {metricLabel(m.code, m.displayName)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeMetric?.valueType === 'NUMERIC' ? (
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: themeColors.textSecondary }]}>
                  {valueFieldLabel(
                    'Giá trị',
                    unitCode || activeMetric.defaultUnitCode
                      ? unitTypeLabel(unitCode || activeMetric.defaultUnitCode, {
                          metricCode: activeMetric.code,
                          symbol: unitCode ? undefined : activeMetric.defaultUnitSymbol,
                        })
                      : 'đơn vị'
                  )}
                </Text>
                <TextInput
                  testID="input-numeric-value" accessibilityLabel="Giá trị số đo"
                  style={[styles.input, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                  placeholder="Ví dụ: 75,5"
                  placeholderTextColor={themeColors.textSecondary}
                  keyboardType="numeric"
                  value={numericValue}
                  onChangeText={setNumericValue}
                />
              </View>
            ) : (
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: themeColors.textSecondary }]}>Nội dung:</Text>
                <TextInput
                  testID="input-text-value" accessibilityLabel="Nội dung số đo"
                  style={[styles.input, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                  placeholder="Nhập giá trị"
                  placeholderTextColor={themeColors.textSecondary}
                  value={textValue}
                  onChangeText={setTextValue}
                />
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: themeColors.textSecondary }]}>Ghi chú (tuỳ chọn):</Text>
              <TextInput
                testID="input-notes" accessibilityLabel="Ghi chú số đo"
                style={[styles.input, styles.textArea, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                placeholder="Ghi chú buổi cân/đo..."
                placeholderTextColor={themeColors.textSecondary}
                multiline
                numberOfLines={3}
                value={notes}
                onChangeText={setNotes}
              />
            </View>

            {validationError && (
              <Text testID="modal-error-text" style={[styles.errorText, { color: themeColors.dangerText }]}>
                {validationError}
              </Text>
            )}
          </View>

          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button" accessibilityLabel="Hủy" testID="btn-cancel-add"
              onPress={close}
              disabled={isSubmitting}
              style={[styles.btn, styles.btnCancel, { borderColor: themeColors.border }]}>
              <Text style={[styles.btnText, { color: themeColors.textPrimary }]}>Hủy</Text>
            </Pressable>

            <Pressable
              testID="btn-submit-add" accessibilityRole="button" accessibilityLabel="Lưu số đo"
              onPress={handleSubmit}
              disabled={isSubmitting}
              style={[styles.btn, styles.btnSubmit, { backgroundColor: themeColors.primary }]}>
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.btnText, { color: '#FFFFFF' }]}>Lưu số đo</Text>
              )}
            </Pressable>
          </View>
    </GymStarSheet>
  );
}

const styles = StyleSheet.create({
  scroll: {
    marginBottom: spacing.md,
  },
  label: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    marginBottom: spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    marginBottom: spacing.md,
  },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    borderWidth: 1,
    marginRight: spacing.sm,
  },
  chipText: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  inputGroup: {
    marginBottom: spacing.md,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    ...typography.body,
  },
  textArea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  errorText: {
    ...typography.bodySmall,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    marginTop: spacing.xs,
  },
  buttonRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  btn: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 90,
  },
  btnCancel: {
    borderWidth: 1,
  },
  btnSubmit: {},
  btnText: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
});
