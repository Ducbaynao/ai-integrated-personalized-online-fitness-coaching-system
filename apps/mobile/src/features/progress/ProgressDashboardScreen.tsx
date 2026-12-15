import { screenBack } from '@/features/shared/screenBack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { router } from 'expo-router';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { useAuth } from '@/features/auth/AuthContext';
import { apiErrorMessage, goalStatusLabels } from '@/localization/displayLabels';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import {
  CONTINUITY_SECTION_TITLE,
  continuityExplanation,
  continuityStateLabel,
  daysSinceLastWorkoutText,
  metricLabel,
  sectionNotice,
  trendLabel,
  withUnit,
} from '@/localization/progressLabels';
import { getAuthSessionBinding } from '@/services/apiClient';
import { progressDashboardApi } from '@/services/progressDashboardApi';
import {
  MetricDelta,
  ProgressDashboardSummary,
  ProgressScope,
} from '@/types/measurement';

interface ProgressDashboardScreenProps {
  studentId?: string;
  relationshipId?: string;
  studentName?: string;
}

export function ProgressDashboardScreen(props: ProgressDashboardScreenProps) {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const key = `${binding.authEpoch}:${binding.capabilityEpoch}:${user?.id}:${activeCapability}:${props.relationshipId ?? 'self'}:${props.studentId ?? 'me'}`;
  return <ProgressDashboardContent key={key} {...props} />;
}

function ProgressDashboardContent({ studentId, relationshipId, studentName }: ProgressDashboardScreenProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const themeColors = getSemanticColors(isDark);

  const [scope, setScope] = useState<ProgressScope>('CURRENT_GOAL');
  const [summary, setSummary] = useState<ProgressDashboardSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const binding = getAuthSessionBinding();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isCurrentContext = useCallback(() => {
    const current = getAuthSessionBinding();
    return mounted.current &&
      current.authEpoch === binding.authEpoch && current.capabilityEpoch === binding.capabilityEpoch;
  }, [binding.authEpoch, binding.capabilityEpoch]);

  const loadData = useCallback(() => {
    let active = true;
    progressDashboardApi.getSummary({ studentId, scope })
      .then(sum => {
        if (!active || !isCurrentContext()) return;
        setErrorMessage(null);
        setSummary(sum);
      })
      .catch((err: any) => {
        if (!active || !isCurrentContext()) return;
        if ([401, 403, 404].includes(err?.status)) {
          setSummary(null);
        }
        setErrorMessage(apiErrorMessage(err, 'Không thể tải bảng tiến độ. Vui lòng thử lại.'));
      })
      .finally(() => {
        if (!active || !isCurrentContext()) return;
        setIsLoading(false);
        setIsRefreshing(false);
      });

    return () => {
      active = false;
    };
  }, [studentId, scope, isCurrentContext]);

  useEffect(() => {
    return loadData();
  }, [loadData]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const renderTrendChip = (direction?: string) => {
    const trend = trendLabel(direction);
    let color = '#4B5563';
    let bg = '#F3F4F6';

    if (trend.tone === 'up') {
      color = '#1D4ED8';
      bg = '#EFF6FF';
    } else if (trend.tone === 'down') {
      color = '#1D4ED8';
      bg = '#EFF6FF';
    } else if (trend.tone === 'unknown') {
      color = '#6B7280';
      bg = '#F9FAFB';
    }

    return (
      <View style={[styles.trendChip, { backgroundColor: bg }]}>
        <Text style={[styles.trendText, { color }]}>
          {trend.tone === 'unknown' ? trend.label : `${trend.symbol} ${trend.label}`}
        </Text>
      </View>
    );
  };

  const formatValue = (value?: number | null) => value == null ? '—' : String(value).replace('.', ',');
  /** Missing stays "—" without a unit; a present value (including 0) gets its unit without a dangling space. */
  const formatWithUnit = (value: number | null | undefined, unitCode?: string | null, metricCode?: string | null) =>
    value !== null && value !== undefined ? withUnit(formatValue(value), unitCode, { metricCode }) : '—';
  const dateLabel = (date: string) => date.split('-').reverse().join('/');
  const measurementNotice = summary
    ? sectionNotice('measurement', summary.measurement.availability, (summary.measurement.metricDeltas?.length ?? 0) > 0)
    : null;
  const workoutNotice = summary ? sectionNotice('workout', summary.workout.availability, true) : null;
  const daysSinceText = summary ? daysSinceLastWorkoutText(summary.continuity.daysSinceLastWorkout) : null;

  return (
    <SafeAreaView edges={['top']} style={[styles.container, { backgroundColor: themeColors.canvas }]}>
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.lg }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại"
          style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}
          onPress={() => screenBack(router, relationshipId ? ('/coaching/' + relationshipId) as never : '/profile')}>
          <AppIcon name="back" color={themeColors.primary} />
        </Pressable>
        <Text accessibilityRole="header" style={[typography.h2, {color:themeColors.textPrimary,flex:1}]}>Tiến độ</Text>
      </View>
      {studentName ? <View style={{flexDirection:'row',paddingHorizontal:16,alignItems:'center',gap:10}}><ChatAvatar name={studentName} size={36} canCoach={false}/><Text numberOfLines={2} style={[typography.body, {flex:1, color: themeColors.textPrimary}]}>{studentName}</Text></View> : null}
      <View style={[styles.scopeBar, { borderBottomColor: themeColors.border }]}>
        <Pressable
          testID="scope-tab-current-goal" accessibilityRole="tab" accessibilityState={{ selected: scope === 'CURRENT_GOAL' }}
          onPress={() => setScope('CURRENT_GOAL')}
          style={[
            styles.scopeTab,
            scope === 'CURRENT_GOAL' && [styles.activeScopeTab, { borderBottomColor: themeColors.primary }],
          ]}>
          <Text
            style={[
              styles.scopeTabText,
              { color: scope === 'CURRENT_GOAL' ? themeColors.primary : themeColors.textSecondary },
            ]}>
            Mục tiêu hiện tại
          </Text>
        </Pressable>

        <Pressable
          testID="scope-tab-lifetime" accessibilityRole="tab" accessibilityState={{ selected: scope === 'LIFETIME' }}
          onPress={() => setScope('LIFETIME')}
          style={[
            styles.scopeTab,
            scope === 'LIFETIME' && [styles.activeScopeTab, { borderBottomColor: themeColors.primary }],
          ]}>
          <Text
            style={[
              styles.scopeTabText,
              { color: scope === 'LIFETIME' ? themeColors.primary : themeColors.textSecondary },
            ]}>
            Toàn bộ thời gian
          </Text>
        </Pressable>
      </View>

      {/* Main Content Area */}
      {isLoading ? (
        <View testID="progress-loading" style={styles.centerContainer}>
          <AppCard state="loading" title="Đang phân tích tiến độ..." />
        </View>
      ) : errorMessage ? (
        <View testID="progress-error" style={styles.centerContainer}>
          <AppCard state="error" title={errorMessage}>
          <AppButton testID="progress-retry-btn" onPress={() => {
              setIsLoading(true);
              loadData();
            }} label="Thử lại" icon="refresh" variant="secondary" />
          </AppCard>
        </View>
      ) : summary ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[themeColors.primary]}
              tintColor={themeColors.primary}
            />
          }>
          {/* Goal Info Card (when in CURRENT_GOAL scope) */}
          {scope === 'CURRENT_GOAL' && summary.goal && (
            <AppCard
              testID="current-goal-card"
              style={{ marginBottom: spacing.md }}>
              <View style={styles.cardHeader}>
                <Text style={[styles.cardTitle, { color: themeColors.textPrimary }]}>{summary.goal.title}</Text>
                <View style={[styles.badge, { backgroundColor: '#DEF7EC' }]}>
                  <Text style={[styles.badgeText, { color: '#03543F' }]}>
                    {(goalStatusLabels as Record<string, string>)[summary.goal.status] ?? 'Chưa xác định trạng thái'}
                  </Text>
                </View>
              </View>

              <Text style={[styles.dateRangeText, { color: themeColors.textSecondary }]}>
                {summary.goal.startDate ? dateLabel(summary.goal.startDate) + ' → ' : ''}
                {summary.goal.targetDate ? dateLabel(summary.goal.targetDate) : 'Đang thực hiện'}
                {summary.goal.durationDays ? ' (' + summary.goal.durationDays + ' ngày)' : ''}
              </Text>

              {summary.goal.targets && summary.goal.targets.length > 0 && (
                <View style={styles.targetsContainer}>
                  <Text style={[styles.sectionSubtitle, { color: themeColors.textSecondary }]}>Chỉ tiêu</Text>
                  {summary.goal.targets.map((tgt, i) => {
                    const exact = tgt.targetValue ?? tgt.targetNumericValue;
                    const min = tgt.targetMinValue, max = tgt.targetMaxValue;
                    const label = exact != null ? formatValue(exact)
                      : min != null && max != null ? formatValue(min) + ' – ' + formatValue(max)
                      : min != null ? '≥ ' + formatValue(min) : max != null ? '≤ ' + formatValue(max) : null;
                    return <Text key={i} style={[styles.targetItem, { color: themeColors.textPrimary }]}>
                      • {metricLabel(tgt.metricCode)}: {label ? withUnit(label, tgt.unitCode, {metricCode:tgt.metricCode}) : 'Chưa đặt'}
                    </Text>;
                  })}
                </View>
              )}
            </AppCard>
          )}

          {/* Measurements Progress & Deltas Card */}
          <AppCard
            testID="measurement-progress-card"
            style={{ marginBottom: spacing.md }}>
            <View style={styles.cardHeader}>
              <AppIcon name="measurement" color={themeColors.primary} /><Text style={[styles.cardTitle, { color: themeColors.textPrimary }]}>Số đo cơ thể</Text>
            </View><View>
              {(!relationshipId || summary.measurement.availability !== 'RESTRICTED') ? <Pressable accessibilityRole="button" style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:8}} testID="nav-to-measurements-btn" onPress={() => router.push((relationshipId ? '/coaching/' + relationshipId + '/measurements' : '/(app)/measurements') as never)} ><AppIcon name="measurement" color={themeColors.primary}/><Text style={{flex:1,color:themeColors.textPrimary}}>Chi tiết số đo</Text><Text style={{fontSize:22,color:themeColors.primary}}>›</Text></Pressable> : null}
            </View>

            {measurementNotice || !summary.measurement.metricDeltas ? (
              <View testID="measurement-section-notice" style={styles.emptyMetricBox}>
                <Text style={[styles.emptySubText, { color: themeColors.textSecondary }]}>
                  {measurementNotice}
                </Text>
              </View>
            ) : (
              <View style={styles.deltasTable}>
                {summary.measurement.metricDeltas.map((delta: MetricDelta, index: number) => {
                  return (
                    <View
                      key={index}
                      testID={`delta-row-${delta.metricCode}`}
                      style={[styles.deltaRow, { borderBottomColor: themeColors.border }]}>
                      <View style={styles.deltaLeft}>
                        <Text style={[styles.metricCodeText, { color: themeColors.textPrimary }]}>
                          {metricLabel(delta.metricCode)}
                        </Text>
                        <Text style={[styles.baselineLatestText, { color: themeColors.textSecondary }]}>
                          {delta.deltaValue != null && delta.baselineValue != null ? 'Ban đầu: ' + formatValue(delta.baselineValue) + ' → ' : ''}Hiện tại:{' '}
                          {formatWithUnit(delta.latestValue, delta.unitCode, delta.metricCode)}
                        </Text>
                      </View>

                      <View style={styles.deltaRight}>
                        {delta.deltaValue !== null && delta.deltaValue !== undefined ? (
                          <Text style={[styles.deltaValueText, { color: themeColors.textPrimary }]}>
                            {delta.unitCode === 'PERCENT' || delta.unitCode === '%' ? formatValue(delta.deltaValue) + ' điểm phần trăm' : withUnit((delta.deltaValue > 0 ? '+' : '') + formatValue(delta.deltaValue), delta.unitCode, {
                              metricCode: delta.metricCode,
                            })}
                          </Text>
                        ) : (
                          <Text style={[styles.deltaValueText, { color: themeColors.textSecondary }]}>—</Text>
                        )}
                        {renderTrendChip(delta.deltaValue == null || delta.baselineValue == null || delta.latestValue == null
                          ? (delta.trendDirection === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT_DATA' : undefined)
                          : delta.deltaValue === 0 ? 'STABLE' : delta.trendDirection)}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </AppCard>

          {/* Workout Adherence & Volume Card */}
          <AppCard
            testID="workout-progress-card"
            style={{ marginBottom: spacing.md }}>
            <Text style={[styles.cardTitle, { color: themeColors.textPrimary }]}>Tuân thủ và khối lượng tập luyện</Text>

            {workoutNotice ? (
              <View testID="workout-section-notice" style={styles.emptyMetricBox}>
                <Text style={[styles.emptySubText, { color: themeColors.textSecondary }]}>{workoutNotice}</Text>
              </View>
            ) : (
              <View style={styles.statsGrid}>
                <View style={styles.statCol}>
                  <Text style={[styles.statValue, { color: themeColors.textPrimary }]}>
                    {summary.workout.adherence?.rawCompletionRate !== null &&
                    summary.workout.adherence?.rawCompletionRate !== undefined
                      ? `${(summary.workout.adherence.rawCompletionRate * 100).toFixed(0)}%`
                      : '—'}
                  </Text>
                  <Text style={[styles.statLabel, { color: themeColors.textSecondary }]}>Tỷ lệ hoàn thành</Text>
                  {summary.workout.adherence?.rawCompletionRate != null && <View style={{marginTop:6,height:5,width:'85%',borderRadius:3,backgroundColor:themeColors.border}}>
                    <View style={{height:5,borderRadius:3,backgroundColor:themeColors.primary,
                      width:`${Math.min(100,Math.max(0,summary.workout.adherence.rawCompletionRate*100))}%`}} />
                  </View>}
                </View>

                <View style={styles.statCol}>
                  <Text style={[styles.statValue, { color: themeColors.textPrimary }]}>
                    {summary.workout.volumeAndIntensity?.workingSetsCompleted ?? '—'}
                  </Text>
                  <Text style={[styles.statLabel, { color: themeColors.textSecondary }]}>Số hiệp chính</Text>
                </View>

                <View style={styles.statCol}>
                  <Text style={[styles.statValue, { color: themeColors.textPrimary }]}>
                    {summary.workout.volumeAndIntensity?.knownVolumeKg !== null &&
                    summary.workout.volumeAndIntensity?.knownVolumeKg !== undefined
                      ? `${summary.workout.volumeAndIntensity.knownVolumeKg.toLocaleString('vi-VN')}\u00a0kg`
                      : '—'}
                  </Text>
                  <Text style={[styles.statLabel, { color: themeColors.textSecondary }]}>Tổng khối lượng</Text>
                </View>
              </View>
            )}
          </AppCard>

          {/* Training Continuity Card */}
          <AppCard
            testID="continuity-card"
            style={{ marginBottom: spacing.md }}>
            <Text style={[styles.cardTitle, { color: themeColors.textPrimary }]}>{CONTINUITY_SECTION_TITLE}</Text>
            <View style={styles.continuityRow}>
              <View style={[styles.badge, { backgroundColor: '#EFF6FF' }]}>
                <Text testID="continuity-state-label" style={[styles.badgeText, { color: '#1E40AF' }]}>
                  {continuityStateLabel(summary.continuity.state)}
                </Text>
              </View>
              {daysSinceText ? (
                <Text style={[styles.daysSinceText, { color: themeColors.textSecondary }]}>{daysSinceText}</Text>
              ) : null}
            </View>
            <Text
              testID="continuity-explanation"
              style={[styles.continuityRationale, { color: themeColors.textSecondary }]}>
              {continuityExplanation(summary.continuity)}
            </Text>
          </AppCard>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { maxWidth: 600, width: '100%', alignSelf: 'center',
    flex: 1,
  },
  scopeBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  scopeTab: {
    minHeight: layout.minimumTouchTarget, paddingHorizontal: spacing.sm,
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeScopeTab: {},
  scopeTabText: {
    ...typography.label,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  scrollContent: {
    width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center',
    padding: spacing.md,
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexWrap: 'wrap', gap: spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  cardTitle: {
    flexShrink: 1,
    ...typography.h3,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  linkText: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  badgeText: {
    ...typography.caption,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  dateRangeText: {
    ...typography.body,
    marginBottom: spacing.xs,
  },
  targetsContainer: {
    marginTop: spacing.xs,
  },
  sectionSubtitle: {
    ...typography.caption,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    marginBottom: 2,
  },
  targetItem: {
    ...typography.bodySmall,
    marginLeft: spacing.xs,
  },
  emptyMetricBox: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  emptySubText: {
    ...typography.body,
    fontFamily: fontFamily.regular, fontWeight: '400',
  },
  deltasTable: {
    marginTop: spacing.xs,
  },
  deltaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  deltaLeft: {
    flex: 1,
  },
  metricCodeText: {
    ...typography.body,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  baselineLatestText: {
    ...typography.bodySmall,
    marginTop: 2,
  },
  deltaRight: {
    alignItems: 'flex-end',
  },
  deltaValueText: {
    ...typography.h3,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  trendChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    marginTop: 2,
  },
  trendText: {
    ...typography.caption,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row', flexWrap:'wrap', rowGap:10,
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  statCol: {
    flexGrow: 1, flexBasis: 108,
    alignItems: 'center',
  },
  statValue: {
    ...typography.h2, fontSize: 18,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  statLabel: {
    ...typography.caption,
    textAlign: 'center',
    marginTop: 2,
  },
  continuityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.xs,
  },
  daysSinceText: {
    ...typography.bodySmall,
  },
  continuityRationale: {
    ...typography.bodySmall,
    marginTop: spacing.xs,
    fontFamily: fontFamily.regular, fontWeight: '400',
  },
  aiNoticeCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  aiNoticeText: {
    ...typography.bodySmall,
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  btnAiSummary: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  btnAiSummaryText: {
    ...typography.label,
    color: '#FFFFFF',
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  centerText: {
    ...typography.body,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  errorTitle: {
    ...typography.body,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  btnRetry: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  btnRetryText: {
    ...typography.label,
    color: '#FFFFFF',
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
});
