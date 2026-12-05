import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, lightSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { useChartIntro } from '../useChartIntro';
import { AppButton } from '@/design-system/components/AppButton';
import { formatIsoDateShort, type WeightSevenDaySummary } from '../dailyDiaryCalendar';

type Props = {
  summary: WeightSevenDaySummary | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onPress: () => void;
};

function formatKg(value: number): string {
  return value.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function WeightSummaryCard({ summary, isLoading, isError, onRetry, onPress }: Props) {
  const intro = useChartIntro('weight', !isLoading && !isError && Boolean(summary));
  const [plotWidth, setPlotWidth] = useState(0);
  const points = summary?.points ?? [];
  const validValues = points.map((p) => p.value).filter((v): v is number => v !== null);
  const minVal = validValues.length > 0 ? Math.min(...validValues) : 0;
  const maxVal = validValues.length > 0 ? Math.max(...validValues) : 0;
  const span = Math.max(0.5, maxVal - minVal);

  const observed = points.flatMap((p, index) => p.value === null ? [] : [{
    x: spacing.xs + ((index + 0.5) / Math.max(1, points.length)) * Math.max(0, plotWidth - spacing.xs * 2),
    y: 14 + ((p.value - minVal) / span) * 56,
  }]);
  const delta = summary?.deltaValue ?? null;
  let deltaLabel: string | null = null;
  if (delta !== null) {
    if (delta < 0) deltaLabel = `Giảm ${formatKg(Math.abs(delta))} ${summary?.latestUnitSymbol ?? 'kg'}`;
    else if (delta > 0) deltaLabel = `Tăng ${formatKg(delta)} ${summary?.latestUnitSymbol ?? 'kg'}`;
    else deltaLabel = 'Ổn định';
  }

  return (
    <Pressable
      testID="home-weight-card"
      accessibilityRole="button"
      accessibilityLabel="Cân nặng 7 ngày gần nhất. Bấm để mở nhật ký số đo"
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { opacity: pressed ? 0.94 : 1 },
      ]}
    >
      <View style={styles.metricTop}>
        <View style={styles.titleBlock}>
          <Text style={styles.sub}>Cân nặng · 7 ngày gần nhất</Text>
          {isLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={lightSemanticColors.primary} size="small" />
              <Text style={styles.loadingText}>Đang tải số đo...</Text>
            </View>
          ) : isError ? (
            <Text style={styles.errorText}>Chưa thể tải số đo</Text>
          ) : summary?.latestValue !== null && summary?.latestValue !== undefined ? (
            <View style={styles.valueRow}>
              <Text testID="home-weight-value" accessibilityLabel={formatKg(summary.latestValue) + " " + summary.latestUnitSymbol} style={[styles.number, { opacity: 0.25 + intro * 0.75 }]}>
                {formatKg(summary.latestValue * intro)}
              </Text>
              <Text style={styles.unit}>{summary.latestUnitSymbol}</Text>
            </View>
          ) : (
            <Text testID="home-weight-empty" style={styles.emptyValue}>
              Chưa có số đo
            </Text>
          )}
          {summary?.latestObservedDate ? (
            <Text style={styles.observedMeta}>
              Ghi nhận gần nhất: {formatIsoDateShort(summary.latestObservedDate)}/{summary.latestObservedDate.slice(0, 4)}
            </Text>
          ) : null}
        </View>

        {deltaLabel ? (
          <View style={styles.trendPill} accessibilityLabel={deltaLabel}>
            <Text style={styles.trendText}>{delta === 0 ? deltaLabel : (delta! < 0 ? 'Giảm ' : 'Tăng ') + formatKg(Math.abs(delta!) * intro) + ' kg'}</Text>
          </View>
        ) : null}
      </View>

      {isError ? (
        <View style={styles.retryWrap}>
          <AppButton label="Thử lại" icon="refresh" variant="secondary" onPress={onRetry} />
        </View>
      ) : null}

      {!isLoading && !isError && points.length > 0 ? (
        <View style={styles.chartWrap}>
          {validValues.length === 0 ? (
            <View style={styles.emptyChartBox}>
              <Text style={styles.emptyChartText}>
                Chưa có điểm đo cân nặng trong 7 ngày qua. Bấm để thêm số đo.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.plotArea} onLayout={(event) => setPlotWidth(event.nativeEvent.layout.width)}>
                <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  style={[StyleSheet.absoluteFill, { width: plotWidth * intro, overflow: 'hidden' }]}>
                  {observed.slice(1).map((end, i) => {
                    const start = observed[i];
                    const dx = end.x - start.x;
                    const dy = end.y - start.y;
                    const length = Math.hypot(dx, dy);
                    return <React.Fragment key={i}>
                      {Array.from({ length: 24 }, (_, j) => {
                        const y = start.y + dy * ((j + 0.5) / 24);
                        return <View key={j} style={{ position: 'absolute', left: start.x + dx * j / 24,
                          bottom: 0, height: y, width: dx / 24 + 0.5, backgroundColor: colors.brand[100], opacity: 0.5 }} />;
                      })}
                      <View style={{ position: 'absolute', left: (start.x + end.x - length) / 2,
                        bottom: (start.y + end.y) / 2, height: 2, width: length,
                        backgroundColor: colors.brand[500], transform: [{ rotate: (-Math.atan2(dy, dx)) + 'rad' }] }} />
                    </React.Fragment>;
                  })}
                </View>
                <View style={[styles.gridLine, { top: 14 }]} />
                <View style={[styles.gridLine, { top: 44 }]} />
                <View style={[styles.gridLine, { top: 74 }]} />
                <View style={styles.pointsRow}>
                  {points.map((pt, idx) => {
                    if (pt.value === null) {
                      return (
                        <View key={pt.dateKey} style={styles.pointCol} />
                      );
                    }
                    const ratio = (pt.value - minVal) / span;
                    const bottomOffset = Math.round(14 + ratio * 56);
                    const isLastValid = idx === points.length - 1 || points.slice(idx + 1).every((n) => n.value === null);
                    return (
                      <View key={pt.dateKey} style={styles.pointCol}>
                        <View
                          style={[
                            styles.dot,
                            isLastValid ? styles.dotHighlight : null,
                            { bottom: bottomOffset, opacity: intro >= (idx + 0.5) / points.length ? 1 : 0 },
                          ]}
                        />
                      </View>
                    );
                  })}
                </View>
              </View>
              <View style={styles.axisRow}>
                {points.map((pt, idx) => (
                  <Text key={pt.dateKey} style={styles.axisLabel}>
                    {idx === 0 || idx === points.length - 1 ? formatIsoDateShort(pt.dateKey) : pt.dateKey.slice(-2)}
                  </Text>
                ))}
              </View>
            </>
          )}
        </View>
      ) : null}
      {!isLoading && !isError && validValues.length === 1 ? <Text style={styles.sub}>Một điểm đo; chưa đủ để xác định xu hướng.</Text> : null}
      {!isLoading && !isError && validValues.length > 0 ? <Text testID="weight-data-text" style={styles.sub}>
        {points.map((p) => formatIsoDateShort(p.dateKey) + ': ' + (p.value === null ? 'chưa đo' : formatKg(p.value) + ' kg')).join(' · ')}
      </Text> : null}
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
  metricTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  titleBlock: { flex: 1, gap: 2 },
  sub: { ...typography.bodySmall, color: '#777488' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, marginTop: 2 },
  number: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 28, lineHeight: 34, color: '#25223A' },
  unit: { ...typography.bodySmall, color: '#777488' },
  emptyValue: { ...typography.h3, color: '#777488', marginTop: spacing.xs },
  observedMeta: { ...typography.caption, color: '#8E8B9D', marginTop: 2 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  loadingText: { ...typography.bodySmall, color: '#777488' },
  errorText: { ...typography.bodySmall, color: colors.danger[600], marginTop: spacing.xs },
  retryWrap: { alignSelf: 'flex-start', marginTop: spacing.xs },
  trendPill: {
    backgroundColor: colors.brand[50],
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  trendText: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600', color: colors.brand[700] },
  chartWrap: { marginTop: spacing.xs },
  emptyChartBox: {
    backgroundColor: '#FAF9FD',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#EEEDF3',
  },
  emptyChartText: { ...typography.caption, color: '#777488', textAlign: 'center' },
  plotArea: { height: 90, position: 'relative', justifyContent: 'flex-end' },
  gridLine: {
    position: 'absolute',
    left: 4,
    right: 4,
    height: 1,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#EFEDF6',
  },
  pointsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  pointCol: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  stem: {
    width: 14,
    backgroundColor: 'rgba(142, 113, 231, 0.14)',
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  dot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.neutral[0],
    borderWidth: 2,
    borderColor: '#8060DA',
  },
  dotHighlight: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2.5,
  },
  missingDot: {
    position: 'absolute',
    bottom: 6,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DDD9EC',
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  axisLabel: { ...typography.caption, color: '#8E8B9D', textAlign: 'center', flex: 1 },
});
