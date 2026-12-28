import { ActivityIndicator, Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import { measurementTime, resolveDiaryTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { CorrectMeasurementRequest, Measurement } from '@/types/measurement';
import { metricLabel, unitTypeLabel, valueFieldLabel, withUnit } from '@/localization/progressLabels';

interface CorrectMeasurementModalProps {
  visible: boolean;
  timezone?: string;
  measurement: Measurement | null;
  isSubmitting: boolean;
  isDark: boolean;
  onClose: () => void;
  onSubmit: (id: string, request: CorrectMeasurementRequest) => Promise<void>;
}

export function CorrectMeasurementModal({
  visible,
  measurement, timezone,
  isSubmitting,
  isDark,
  onClose,
  onSubmit,
}: CorrectMeasurementModalProps) {
  const [numericValue, setNumericValue] = useState(
    measurement?.numericValue !== undefined && measurement?.numericValue !== null
      ? measurement.numericValue.toString()
      : ''
  );
  const [textValue, setTextValue] = useState(measurement?.textValue || '');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const themeColors = getSemanticColors(isDark);
  const live = useDiaryScope(`correct-measurement:${measurement?.id ?? ''}`, visible);
  const submitting = useRef(false);

  if (!measurement) return null;

  const handleSubmit = async () => {
    if (!live() || submitting.current || isSubmitting) return;
    setValidationError(null);

    if (!reason.trim()) {
      setValidationError('Vui lòng nhập lý do điều chỉnh số đo (bắt buộc)');
      return;
    }

    let parsedNumeric: number | undefined = undefined;
    if (measurement.numericValue !== undefined && measurement.numericValue !== null) {
      if (!numericValue.trim()) {
        setValidationError('Vui lòng nhập giá trị số điều chỉnh');
        return;
      }
      const val = /^[+-]?\d+(?:[.,]\d+)?$/.test(numericValue.trim()) ? Number(numericValue.trim().replace(',', '.')) : NaN;
      if (!Number.isFinite(val)) {
        setValidationError('Giá trị số không hợp lệ');
        return;
      }
      parsedNumeric = val;
    }

    submitting.current = true;
    try {
      await onSubmit(measurement.id, {
        numericValue: parsedNumeric,
        textValue: textValue.trim() || undefined,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
      });

      if (live()) onClose();
    } catch {
      if (live()) setValidationError('Không thể điều chỉnh số đo');
    } finally { submitting.current = false; }
  };

  if (!visible) return null;
  const close = () => { if (!submitting.current && !isSubmitting && live()) onClose(); };
  return (
    <GymStarSheet title="Điều chỉnh số đo" onClose={close}>
          <View style={styles.scroll}>
            <View style={[styles.infoBox, { backgroundColor: themeColors.surfaceSubtle, borderColor: themeColors.border }]}>
              <Text style={[styles.infoLabel, { color: themeColors.textSecondary }]}>
                Chỉ số: <Text style={{ color: themeColors.textPrimary, fontFamily: fontFamily.bold, fontWeight: '700' }}>{metricLabel(measurement.metricCode, measurement.metricDisplayName)}</Text>
              </Text>
              <Text style={[styles.infoLabel, { color: themeColors.textSecondary }]}>
                Giá trị ban đầu:{' '}
                <Text style={{ color: themeColors.textPrimary, fontFamily: fontFamily.bold, fontWeight: '700' }}>
                  {measurement.numericValue !== null && measurement.numericValue !== undefined
                    ? withUnit(measurement.numericValue, measurement.unitCode, { metricCode: measurement.metricCode, symbol: measurement.unitSymbol })
                    : measurement.textValue || '—'}
                </Text>
              </Text>
              <Text style={[styles.infoLabel, { color: themeColors.textSecondary }]}>
                Thời điểm đo: {(measurementTime(measurement.measuredAt,resolveDiaryTimezone(timezone)) ?? 'Chưa rõ thời điểm')}
              </Text>
            </View>

            {measurement.numericValue !== null && measurement.numericValue !== undefined && (
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: themeColors.textSecondary }]}>
                  {valueFieldLabel(
                    'Giá trị mới',
                    unitTypeLabel(measurement.unitCode, { metricCode: measurement.metricCode, symbol: measurement.unitSymbol })
                  )}
                </Text>
                <TextInput
                  testID="input-correct-numeric-value" accessibilityLabel="Giá trị số đo mới"
                  style={[styles.input, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                  keyboardType="numeric"
                  value={numericValue}
                  onChangeText={setNumericValue}
                />
              </View>
            )}

            {measurement.textValue !== null && measurement.textValue !== undefined && (
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: themeColors.textSecondary }]}>Nội dung mới:</Text>
                <TextInput
                  testID="input-correct-text-value" accessibilityLabel="Nội dung số đo mới"
                  style={[styles.input, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                  value={textValue}
                  onChangeText={setTextValue}
                />
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: themeColors.textSecondary }]}>Lý do điều chỉnh (bắt buộc):</Text>
              <TextInput
                testID="input-correct-reason" accessibilityLabel="Lý do điều chỉnh"
                style={[styles.input, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                placeholder="Ví dụ: Nhập nhầm số cân sáng nay..."
                placeholderTextColor={themeColors.textSecondary}
                value={reason}
                onChangeText={setReason}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: themeColors.textSecondary }]}>Ghi chú thêm:</Text>
              <TextInput
                testID="input-correct-notes" accessibilityLabel="Ghi chú điều chỉnh"
                style={[styles.input, styles.textArea, { color: themeColors.textPrimary, borderColor: themeColors.border }]}
                placeholder="Ghi chú chi tiết..."
                placeholderTextColor={themeColors.textSecondary}
                multiline
                numberOfLines={2}
                value={notes}
                onChangeText={setNotes}
              />
            </View>

            {validationError && (
              <Text testID="correct-error-text" style={[styles.errorText, { color: themeColors.dangerText }]}>
                {validationError}
              </Text>
            )}
          </View>

          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button" accessibilityLabel="Hủy" testID="btn-cancel-correct"
              onPress={close}
              disabled={isSubmitting}
              style={[styles.btn, styles.btnCancel, { borderColor: themeColors.border }]}>
              <Text style={[styles.btnText, { color: themeColors.textPrimary }]}>Hủy</Text>
            </Pressable>

            <Pressable
              testID="btn-submit-correct" accessibilityRole="button" accessibilityLabel="Xác nhận sửa"
              onPress={handleSubmit}
              disabled={isSubmitting}
              style={[styles.btn, styles.btnSubmit, { backgroundColor: themeColors.primary }]}>
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.btnText, { color: '#FFFFFF' }]}>Xác nhận sửa</Text>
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
  infoBox: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  infoLabel: {
    ...typography.body,
    marginBottom: spacing.xs,
  },
  label: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    marginBottom: spacing.xs,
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
    minHeight: 60,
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
