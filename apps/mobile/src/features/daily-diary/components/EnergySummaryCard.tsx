import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, lightSemanticColors } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { useChartIntro } from '../useChartIntro';
import { AppButton } from '@/design-system/components/AppButton';
import { formatIsoDateShort } from '../dailyDiaryCalendar';
import type { SevenDayEnergySummary } from '../dailyDiaryQueries';

type Props = {
  energy: SevenDayEnergySummary | undefined;
  todayKey: string;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onPress: () => void;
};

function formatKcal(value: number): string {
  return Math.round(value).toLocaleString('vi-VN');
}

export function EnergySummaryCard({ energy, todayKey, isLoading, isError, onRetry, onPress }: Props) {
  const intro = useChartIntro('energy', !isLoading && !isError && Boolean(energy));
  const days = energy?.days ?? [];
  const allValues = days.flatMap((d) => [d.intakeKcal ?? 0, d.exerciseKcal ?? 0]);
  const maxVal = Math.max(500, ...allValues);

  const todayShort = formatIsoDateShort(todayKey);
  const intakeDisplay =
    energy?.todayIntakeKcal !== null && energy?.todayIntakeKcal !== undefined
      ? `${formatKcal(energy.todayIntakeKcal)}${energy.todayIntakePartial ? '+' : ''}`
      : energy?.todayIntakeState === 'TIMEZONE_CONFLICT'
        ? 'Khác múi giờ'
        : energy?.todayIntakeState === 'NOT_LOGGED' || !energy ? 'Chưa ghi' : 'Chưa xác định';

  const exerciseDisplay =
    energy?.todayExerciseKcal !== null && energy?.todayExerciseKcal !== undefined
      ? formatKcal(energy.todayExerciseKcal)
      : 'Chưa có dữ liệu';

  return (
    <Pressable
      testID="home-energy-card"
      accessibilityRole="button"
      accessibilityLabel="Năng lượng mỗi ngày. Bấm để mở nhật ký dinh dưỡng"
      onPress={onPress}
      style={({ pressed }) => [styles.card, { opacity: pressed ? 0.94 : 1 }]}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Năng lượng mỗi ngày</Text>
        <Text style={styles.unitTag}>kcal</Text>
      </View>

      {isLoading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={lightSemanticColors.primary} size="small" />
          <Text style={styles.sub}>Đang tải dữ liệu năng lượng...</Text>
        </View>
      ) : isError ? (
        <View style={styles.errorWrap}>
          <Text style={styles.errorText}>Chưa thể tải dữ liệu dinh dưỡng.</Text>
          <AppButton label="Thử lại" icon="refresh" variant="secondary" onPress={onRetry} />
        </View>
      ) : (
        <>
          <View style={styles.numbersRow}>
            <View style={styles.statCol}>
              <Text
                testID="home-calorie-in-value"
                accessibilityLabel={intakeDisplay}
                style={[
                  styles.bigNumber,
                  energy?.todayIntakeKcal == null ? styles.unknownNumber : null,
                ]}
              >
                {energy?.todayIntakeKcal != null ? formatKcal(energy.todayIntakeKcal * intro) + (energy.todayIntakePartial ? '+' : '') : intakeDisplay}
              </Text>
              <View style={styles.legendRow}>
                <View style={[styles.dot, { backgroundColor: '#8B71DF' }]} />
                <Text style={styles.legendText}>
                  Calo nạp · {todayShort}
                  {energy?.todayIntakePartial ? ' (chưa đủ)' : ''}
                </Text>
              </View>
            </View>

            <View style={styles.statCol}>
              <Text
                testID="home-calorie-out-value"
                style={[
                  styles.bigNumber,
                  energy?.todayExerciseKcal == null ? styles.unknownNumber : null,
                ]}
              >
                {exerciseDisplay}
              </Text>
              <View style={styles.legendRow}>
                <View style={[styles.dot, { backgroundColor: '#F2B47C' }]} />
                <Text style={styles.legendText}>Vận động · {todayShort}</Text>
              </View>
            </View>
          </View>

          <Text style={styles.sub}>Thực tế đã ghi, không phải mục tiêu. Dấu +: ngày chưa đầy đủ hoặc còn món chưa định lượng.</Text>
          <Text style={styles.sub}>Chưa có dữ liệu năng lượng vận động. Chỉ số này khác tổng năng lượng tiêu hao cả ngày.</Text>
          {days.length > 0 ? (
            <View style={styles.chartWrap}>
              <View style={styles.barPlotArea}>
                <View style={[styles.gridLine, { bottom: 0 }]} />
                <View style={[styles.gridLine, { bottom: 42 }]} />
                <View style={styles.barsRow}>
                  {days.map((d, index) => {
                    const barIntro = Math.max(0, Math.min(1, (intro - index * 0.03) / 0.8));
                    const inHeight =
                      d.intakeKcal !== null && d.intakeKcal > 0
                        ? Math.max(6, Math.round((d.intakeKcal / maxVal) * 78))
                        : 0;
                    const outHeight =
                      d.exerciseKcal !== null && d.exerciseKcal > 0
                        ? Math.max(6, Math.round((d.exerciseKcal / maxVal) * 78))
                        : 0;
                    return (
                      <View key={d.dateKey} style={styles.barDayGroup}>
                        <View style={styles.barPair}>
                          <View
                            style={[
                              styles.bar,
                              {
                                height: inHeight * barIntro,
                                backgroundColor: inHeight > 0 ? '#8B71DF' : 'transparent',
                              },
                            ]}
                          />
                          <View
                            style={[
                              styles.bar,
                              {
                                height: outHeight * barIntro,
                                backgroundColor: outHeight > 0 ? '#F2B47C' : 'transparent',
                              },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
              <View style={styles.axisRow}>
                {days.map((d, idx) => (
                  <Text key={d.dateKey} style={styles.axisLabel}>
                    {idx === 0 || idx === days.length - 1 ? formatIsoDateShort(d.dateKey) : d.dateKey.slice(-2)}
                  </Text>
                ))}
              </View>
            </View>
          ) : null}
          <Text testID="energy-data-text" style={styles.sub}>
            {days.map((d) => formatIsoDateShort(d.dateKey) + ': ' + (d.intakeKcal === null ? 'chưa xác định' : formatKcal(d.intakeKcal) + (d.intakePartial ? '+ kcal, chưa đủ' : ' kcal'))).join(' · ')}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: 20,
    padding: spacing.lg,
    gap: spacing.sm,
    shadowColor: '#292239',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 14,
    elevation: 2,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 16, lineHeight: 22, color: '#25223A' },
  unitTag: { ...typography.caption, color: '#777488' },
  sub: { ...typography.bodySmall, color: '#777488' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  errorWrap: { gap: spacing.sm, alignItems: 'flex-start' },
  errorText: { ...typography.bodySmall, color: colors.danger[600] },
  numbersRow: { flexDirection: 'row', gap: spacing.xl, marginTop: spacing.xs, flexWrap: 'wrap' },
  statCol: { gap: 2, minWidth: 120 },
  bigNumber: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 23, lineHeight: 28, color: '#25223A' },
  unknownNumber: { fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 16, lineHeight: 24, color: '#777488' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { ...typography.caption, color: '#777488' },
  chartWrap: { marginTop: spacing.xs },
  barPlotArea: { height: 84, position: 'relative', justifyContent: 'flex-end' },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#EFEDF6',
  },
  barsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  barDayGroup: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  bar: { width: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  axisLabel: { ...typography.caption, color: '#8E8B9D', textAlign: 'center', flex: 1 },
});
