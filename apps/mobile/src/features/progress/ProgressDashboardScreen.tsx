import { ProgressThumbnail } from './ProgressPreview';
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
import { UploadProgressPhotoModal } from '@/features/progress/components/UploadProgressPhotoModal';
import { useAuth } from '@/features/auth/AuthContext';
import { apiErrorMessage, goalStatusLabels } from '@/localization/displayLabels';
import { formatContextFreeInstant } from '@/localization/instantDisplay';
import {
  CONTINUITY_SECTION_TITLE,
  continuityExplanation,
  continuityStateLabel,
  daysSinceLastWorkoutText,
  metricLabel,
  photoViewLabel,
  sectionNotice,
  trendLabel,
  unitLabel,
  withUnit,
} from '@/localization/progressLabels';
import { measurementApi } from '@/services/measurementApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { progressDashboardApi } from '@/services/progressDashboardApi';
import {
  MetricDelta,
  ProgressDashboardSummary,
  ProgressPhoto,
  ProgressScope,
  UploadProgressPhotoParams,
} from '@/types/measurement';

interface ProgressDashboardScreenProps {
  studentId?: string;
  relationshipId?: string;
  studentName?: string;
  canViewPhotos?: boolean;
  canUploadPhoto?: boolean;
  readOnly?: boolean;
}

export function ProgressDashboardScreen(props: ProgressDashboardScreenProps) {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const key = `${binding.authEpoch}:${binding.capabilityEpoch}:${user?.id}:${activeCapability}:${props.relationshipId ?? 'self'}:${props.studentId ?? 'me'}:${props.readOnly ?? false}:${props.canUploadPhoto}:${props.canViewPhotos}`;
  return <ProgressDashboardContent key={key} {...props} />;
}

function ProgressDashboardContent({ studentId, relationshipId, studentName, canViewPhotos = true, canUploadPhoto = false, readOnly = false }: ProgressDashboardScreenProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const themeColors = getSemanticColors(isDark);

  const [scope, setScope] = useState<ProgressScope>('CURRENT_GOAL');
  const [summary, setSummary] = useState<ProgressDashboardSummary | null>(null);
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const binding = getAuthSessionBinding();
  const contextKey = `${binding.authEpoch}:${binding.capabilityEpoch}:${studentId ?? 'me'}:${readOnly}`;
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
    Promise.all([
      progressDashboardApi.getSummary({
        studentId,
        scope,
      }),
      canViewPhotos ? measurementApi.listProgressPhotos({
        studentId,
        size: 20,
      }) : Promise.resolve({content: []}),
    ])
      .then(([sum, photoPage]) => {
        if (!active || !isCurrentContext()) return;
        setErrorMessage(null);
        setSummary(sum);
        setPhotos(photoPage.content);
      })
      .catch((err: any) => {
        if (!active || !isCurrentContext()) return;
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
  }, [studentId, scope, isCurrentContext, canViewPhotos]);

  useEffect(() => {
    return loadData();
  }, [loadData]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const handleUploadPhoto = async (params: UploadProgressPhotoParams) => {
    if ((readOnly && (!canUploadPhoto || !studentId || !relationshipId)) || !isCurrentContext()) return;
    setIsUploadingPhoto(true);
    try {
      await measurementApi.uploadProgressPhoto({
        ...params,
        studentId,
      }, isCurrentContext);
      if (isCurrentContext()) loadData();
    } finally {
      if (isCurrentContext()) setIsUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    try {
      await measurementApi.deleteProgressPhoto(photoId);
      setPhotos(prev => prev.filter(p => p.id !== photoId));
    } catch (err: any) {
      alert(apiErrorMessage(err, 'Không thể xóa ảnh. Vui lòng thử lại.'));
    }
  };

  const renderTrendChip = (direction?: string) => {
    const trend = trendLabel(direction);
    let color = '#4B5563';
    let bg = '#F3F4F6';

    if (trend.tone === 'up') {
      color = '#1D4ED8';
      bg = '#EFF6FF';
    } else if (trend.tone === 'down') {
      color = '#047857';
      bg = '#ECFDF5';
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
        <AppButton label="Quay lại" icon="back" variant="ghost" onPress={() => screenBack(router, relationshipId ? ('/coaching/' + relationshipId) as never : '/profile')} /><AppIcon name="progress" color={themeColors.primary} /><Text accessibilityRole="header" style={[typography.h1, { color: themeColors.textPrimary, flex: 1 }]}>Tiến độ</Text>
      </View>
      {studentName ? <Text style={[typography.body, {paddingHorizontal: 16, color: themeColors.textSecondary}]}>{studentName}</Text> : null}
      {/* Scope Selector Bar */}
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
              {(!relationshipId || summary.measurement.availability !== 'RESTRICTED') ? <AppButton testID="nav-to-measurements-btn" onPress={() => router.push((relationshipId ? '/coaching/' + relationshipId + '/measurements' : '/(app)/measurements') as never)} label="Chi tiết số đo" icon="measurement" variant="secondary" /> : null}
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
                          Ban đầu: {formatValue(delta.baselineValue)} → Hiện tại:{' '}
                          {formatWithUnit(delta.latestValue, delta.unitCode, delta.metricCode)}
                        </Text>
                      </View>

                      <View style={styles.deltaRight}>
                        {delta.deltaValue !== null && delta.deltaValue !== undefined ? (
                          <Text style={[styles.deltaValueText, { color: themeColors.textPrimary }]}>
                            {withUnit((delta.deltaValue > 0 ? '+' : '') + formatValue(delta.deltaValue), delta.unitCode, {
                              metricCode: delta.metricCode,
                            })}
                          </Text>
                        ) : (
                          <Text style={[styles.deltaValueText, { color: themeColors.textSecondary }]}>—</Text>
                        )}
                        {renderTrendChip(delta.trendDirection)}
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
                      ? `${summary.workout.volumeAndIntensity.knownVolumeKg.toLocaleString()} kg`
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

          {/* Progress Photos Gallery */}
          {canViewPhotos ? <AppCard
            testID="photos-gallery-card"
            style={{ marginBottom: spacing.md }}>
            <View style={styles.cardHeader}>
              <AppIcon name="photo" color={themeColors.primary} /><Text style={[styles.cardTitle, { color: themeColors.textPrimary }]}>Hình ảnh tiến độ</Text>
              {(!readOnly || canUploadPhoto) && (
                <AppButton testID="upload-photo-btn" onPress={() => setIsUploadModalOpen(true)} label="Thêm ảnh" icon="plus" variant="secondary" />
              )}
            </View>

            {photos.length === 0 ? (
              <View style={styles.emptyMetricBox}>
                <Text style={[styles.emptySubText, { color: themeColors.textSecondary }]}>
                  Chưa có ảnh tiến độ nào được tải lên.
                </Text>
              </View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photosScroll}>
                {photos.map(p => (
                  <View
                    key={p.id}
                    testID={`photo-card-${p.id}`}
                    style={[styles.photoCard, { backgroundColor: themeColors.surfaceSubtle, borderColor: themeColors.border }]}>
                    <ProgressThumbnail id={p.id} />
                    <View>
                      <Text style={[styles.photoViewTypeText, { color: themeColors.textSecondary }]}>
                        {photoViewLabel(p.viewType)}
                      </Text>
                      {p.weightAtTime ? (
                        <Text style={[styles.photoWeightText, { color: themeColors.textPrimary }]}>
                          {formatValue(p.weightAtTime)} {unitLabel(p.weightUnitCode) || 'kg'}
                        </Text>
                      ) : null}
                    </View>
                    <Text testID={`photo-taken-at-${p.id}`} style={[styles.photoDateText, { color: themeColors.textSecondary }]}>
                      {formatContextFreeInstant(p.takenAt) ?? 'Chưa rõ thời điểm chụp'}
                    </Text>
                    {!readOnly && (
                      <AppButton testID={`btn-delete-photo-${p.id}`} onPress={() => handleDeletePhoto(p.id)} label="Xóa" icon="trash" variant="danger" />
                    )}
                  </View>
                ))}
              </ScrollView>
            )}
          </AppCard> : null}

          {/* AI Progress Summary banner (Optional F04 integration) */}
          <AppCard style={[styles.aiNoticeCard, { backgroundColor: themeColors.surfaceSubtle, borderColor: themeColors.border }]}>
            <AppButton testID="btn-open-ai-summary" onPress={() => router.push((relationshipId ? '/coaching/' + relationshipId + '/progress-summary' : '/(app)/progress-summary') as never)} label="Tóm tắt tiến độ AI" icon="summary" variant="secondary" />
          </AppCard>
        </ScrollView>
      ) : null}

      {isUploadModalOpen && <UploadProgressPhotoModal studentName={readOnly ? studentName : undefined}
        key={contextKey}
        visible={isUploadModalOpen}
        isSubmitting={isUploadingPhoto}
        isDark={isDark}
        onClose={() => setIsUploadModalOpen(false)}
        onSubmit={handleUploadPhoto}
      />}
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    ...typography.h2,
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
  photosScroll: {
    flexDirection: 'row',
    marginTop: spacing.xs,
  },
  photoCard: {
    width: 110,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xs,
    marginRight: spacing.sm,
    alignItems: 'center',
  },
  photoPlaceholder: {
    width: '100%',
    height: 90,
    backgroundColor: '#E5E7EB',
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  photoViewTypeText: {
    ...typography.caption,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  photoWeightText: {
    ...typography.bodySmall,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    marginTop: 2,
  },
  photoDateText: {
    ...typography.caption,
  },
  btnDeletePhoto: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  deletePhotoText: {
    ...typography.caption,
    color: '#EF4444',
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
