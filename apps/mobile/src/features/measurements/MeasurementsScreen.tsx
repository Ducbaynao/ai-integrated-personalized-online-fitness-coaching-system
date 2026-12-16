import { AppIcon } from '@/design-system/components/AppIcon';
import { measurementDay, measurementTime, resolveDiaryTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { useAuth } from '@/features/auth/AuthContext';
import { QueryClientContext } from '@tanstack/react-query';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { bodyMetrics, validMetricValue } from '@/features/measurements/bodyMetricData';
import { AddMeasurementModal } from '@/features/measurements/components/AddMeasurementModal';
import { CorrectMeasurementModal } from '@/features/measurements/components/CorrectMeasurementModal';
import { measurementApi } from '@/services/measurementApi';
import {
  CorrectMeasurementRequest,
  Measurement,
  MetricDefinition,
  RecordMeasurementRequest,
} from '@/types/measurement';
import { metricLabel, withUnit } from '@/localization/progressLabels';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { AppButton } from '@/design-system/components/AppButton';
import { useRouter } from 'expo-router';

interface MeasurementsScreenProps {
  studentId?: string;
  studentName?: string;
  relationshipId?: string;
  readOnly?: boolean;
  initialMetricCode?: string;
  metricLocked?: boolean;
}

function isCorrected(row: Measurement) {
  return row.validationStatus === 'SUPERSEDED' || Boolean(row.supersededById);
}

function formatLockedJournalTitle(code: string, displayName?: string): string {
  const bodyLabel = bodyMetrics.find(item => item.code === code)?.label;
  const raw = bodyLabel || metricLabel(code, displayName);
  if (!raw) return 'Nhật ký số đo';
  return `Nhật ký ${raw.charAt(0).toLowerCase()}${raw.slice(1)}`;
}

export function MeasurementsScreen(props: MeasurementsScreenProps) {
  const binding = getAuthSessionBinding();
  if (props.relationshipId && !props.studentId) return <Text>Không xác định được học viên.</Text>;
  return (
    <MeasurementHistory
      key={`${props.studentId ?? 'self'}:${props.relationshipId ?? ''}:${props.readOnly}:${props.initialMetricCode ?? 'all'}:${props.metricLocked ? 'locked' : 'free'}:${binding.authEpoch}:${binding.capabilityEpoch}`}
      {...props}
    />
  );
}

function MeasurementHistory({ studentId, studentName, relationshipId, readOnly = false, initialMetricCode, metricLocked = false }: MeasurementsScreenProps) {
  const {user} = useAuth();
  const timezone = resolveDiaryTimezone(user?.timezone);
  const client = React.useContext(QueryClientContext);
  const refreshMetrics = async () => {
    const owner = studentId || user?.id;
    if (owner && live()) await Promise.all([
      client?.invalidateQueries({queryKey:['body-snapshot',owner]}),
      client?.invalidateQueries({queryKey:['daily-diary','weight-7d',owner]}),
    ]);
  };
  const normalizedInitialCode = initialMetricCode?.trim() || null;
  const isLockedMetricMode = Boolean(metricLocked && normalizedInitialCode);
  const viewingStudent = Boolean(relationshipId || (studentId && readOnly));
  const effectiveReadOnly = !!relationshipId || readOnly || isLockedMetricMode;
  const router = useRouter();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const themeColors = getSemanticColors(isDark);
  const live = useDiaryScope(`measurement-history:${studentId ?? 'self'}:${readOnly}`);
  const binding = getAuthSessionBinding();
  const sequence = useRef(0);
  const writing = useRef(false);

  const [metrics, setMetrics] = useState<MetricDefinition[]>([]);
  const [selectedMetricCode, setSelectedMetricCode] = useState<string | null>(normalizedInitialCode);
  const [hasHiddenRows, setHasHiddenRows] = useState(false);
  const [showCorrected, setShowCorrected] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false);

  const [editingMeasurement, setEditingMeasurement] = useState<Measurement | null>(null);
  const [isSubmittingCorrect, setIsSubmittingCorrect] = useState(false);

  const loadData = useCallback(async (page = 0) => {
    if (!live()) return;
    const requestId = ++sequence.current;
    const current = () => live() && requestId === sequence.current;
    const scope = { authEpoch: binding.authEpoch, capabilityEpoch: binding.capabilityEpoch, shouldContinue: current };
    // Page numbers refer to the unfiltered API history, including deleted and replaced rows.
    const readPage = async () => {
      let cursor = page;
      while (current()) {
        const history = await measurementApi.getMeasurements({
          studentId, timezone, metricCode: selectedMetricCode || undefined, size: 50, page: cursor, sort: 'desc',
        }, scope);
        if (!current()) return;
        const visible = history.content.filter(row =>
          row.validationStatus !== 'REJECTED' && (showCorrected || !isCorrected(row))
          && (!selectedMetricCode || row.metricCode === selectedMetricCode));
        if (visible.length || !history.hasMore || !history.content.length) {
          return { visible, hasHidden: cursor > page || history.content.length > visible.length, next: history.hasMore && history.content.length ? cursor + 1 : null };
        }
        cursor++;
      }
    };
    return Promise.all([measurementApi.getMetricDefinitions(scope), readPage()])
      .then(([metricDefs, history]) => {
        if (!current() || !history) return;
        setErrorMessage(null);
        setMoreError(false);
        setMetrics(metricDefs);
        if (!page) setHasHiddenRows(history.hasHidden);
        setMeasurements(previous => page
          ? [...previous, ...history.visible.filter(row => !previous.some(old => old.id === row.id))]
          : history.visible);
        setNextPage(history.next);
      })
      .catch((err: { status?: number }) => {
        if (!current()) return;
        if (err?.status === 403 || err?.status === 404) {
          setMeasurements([]); setNextPage(null); setEditingMeasurement(null); setIsAddModalOpen(false);
          setErrorMessage('Bạn không còn quyền xem số đo này.');
          return;
        }
        if (page > 0) { setMoreError(true); return; }
        setErrorMessage('Không thể tải dữ liệu số đo. Vui lòng thử lại.');
      })
      .finally(() => {
        if (!current()) return;
        setIsLoading(false);
        setIsRefreshing(false);
        setLoadingMore(false);
      });

  }, [timezone, studentId, selectedMetricCode, showCorrected, live, binding.authEpoch, binding.capabilityEpoch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const changeFilter = (code: string | null, includeCorrected: boolean) => {
    if (!live() || writing.current || (isLockedMetricMode && code !== selectedMetricCode)) return;
    if (code === selectedMetricCode && includeCorrected === showCorrected) return;
    sequence.current++;
    setExpanded(null);
    setMeasurements([]); setNextPage(null); setIsLoading(true); setLoadingMore(false); setMoreError(false);
    setSelectedMetricCode(code);
    setShowCorrected(includeCorrected);
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const handleAddMeasurement = async (request: RecordMeasurementRequest) => {
    if (!live() || effectiveReadOnly || writing.current) return;
    writing.current = true;
    setIsSubmittingAdd(true);
    try {
      await measurementApi.recordMeasurement({
        ...request,
        studentId: studentId || request.studentId,
      }, { authEpoch: binding.authEpoch, capabilityEpoch: binding.capabilityEpoch, shouldContinue: live });
      await Promise.all([loadData(),refreshMetrics()]);
    } finally {
      writing.current = false;
      if (live()) setIsSubmittingAdd(false);
    }
  };

  const handleCorrectMeasurement = async (id: string, request: CorrectMeasurementRequest) => {
    if (!live() || effectiveReadOnly || writing.current) return;
    writing.current = true;
    setIsSubmittingCorrect(true);
    try {
      await measurementApi.correctMeasurement(id, request, { authEpoch: binding.authEpoch, capabilityEpoch: binding.capabilityEpoch, shouldContinue: live });
      await Promise.all([loadData(),refreshMetrics()]);
    } finally {
      writing.current = false;
      if (live()) setIsSubmittingCorrect(false);
    }
  };

  const renderStatusBadge = (status: string) => {
    let bg = themeColors.surfaceSubtle;
    let text = '#6B7280';
    let label = status;

    if (status === 'VALID') {
      return null;
    } else if (status === 'SUSPECT') {
      bg = '#FEF08A';
      text = '#854D0E';
      label = 'Cần kiểm tra (Nghi ngờ)';
    } else if (status === 'SUPERSEDED') {
      bg = '#F3F4F6';
      text = '#9CA3AF';
      label = 'Đã sửa';
    }

    return (
      <View style={[styles.statusBadge, { backgroundColor: bg }]}>
        <Text style={[styles.statusBadgeText, { color: text }]}>{label}</Text>
      </View>
    );
  };

  const dayKey = (row: Measurement) => measurementDay(row.measuredAt,timezone);
    const day = (row: Measurement) => measurementTime(row.measuredAt,timezone)?.replace(/\d{2}:\d{2},?/, '').trim() || 'Chưa rõ ngày';
  const renderMeasurementItem = ({ item, index }: { item: Measurement; index: number }) => {
    const kg = item.metricCode === 'WEIGHT' ? validMetricValue(item, 'KG') : null;
    const isSuperseded = isCorrected(item);

    return (
      <>
      {(!index || dayKey(measurements[index-1]) !== dayKey(item)) ? <Text style={{paddingVertical:10,color:themeColors.textSecondary}}>{day(item)}</Text> : null}
      <View
        testID={`measurement-item-${item.id}`}
        style={[
          styles.itemCard,
          {
            backgroundColor: themeColors.surface,
            borderColor: themeColors.border,
            opacity: isSuperseded ? 0.6 : 1,
          },
        ]}>
        <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        <View style={{flex:1}}>
        <View style={styles.itemHeader}>
          <Text style={[styles.metricTitle, { color: themeColors.textPrimary }]}>
            {metricLabel(item.metricCode, item.metricDisplayName)}
          </Text>
          {renderStatusBadge(isSuperseded ? 'SUPERSEDED' : item.validationStatus)}
        </View>

        <View style={styles.metaRow}>
          <Text style={[styles.metaText, { color: themeColors.textSecondary }]}>
            {measurementTime(item.measuredAt,timezone)?.match(/\d{2}:\d{2}/)?.[0] ?? 'Chưa rõ thời điểm'}
          </Text>
          <Text style={styles.metaText}>{timezone}</Text>
          {item.notes?.trim() ? (
            <Pressable accessibilityRole="button" accessibilityState={{expanded:expanded===item.id}} onPress={() => setExpanded(expanded===item.id ? null : item.id)} style={{flex:1, minWidth:0}}>
            <Text style={[styles.notesText, { color: themeColors.textSecondary }]} numberOfLines={expanded===item.id ? undefined : 1}>
              {item.notes}
            </Text></Pressable>
          ) : null}
        </View>
        </View>
        <View style={[styles.valueRow, {maxWidth:'55%',marginVertical:0}]}>
          <Text
            style={[
              styles.itemValue,
              {
                color: themeColors.textPrimary,
                textDecorationLine: isSuperseded ? 'line-through' : 'none',
              },
            ]}>
            {kg != null && item.unitCode !== 'KG' ? withUnit(String(Number(kg.toFixed(2))).replace('.',','), 'KG', {metricCode:'WEIGHT',symbol:'kg'}) : item.numericValue !== null && item.numericValue !== undefined
              ? withUnit(String(item.numericValue).replace('.', ','), item.unitCode, { metricCode: item.metricCode, symbol: item.unitSymbol })
              : item.textValue || '—'}
          </Text>

          {!effectiveReadOnly && !isSuperseded && (
            <Pressable
              testID={`btn-correct-${item.id}`}
              onPress={() => setEditingMeasurement(item)}
              style={[styles.btnCorrect, { borderColor: themeColors.border }]}>
              <Text style={[styles.btnCorrectText, { color: themeColors.primary }]}>Sửa</Text>
            </Pressable>
          )}
        </View>

        </View>
      </View></>
    );
  };

  const matchedLockedMetric = isLockedMetricMode && selectedMetricCode
    ? metrics.find(m => m.code === selectedMetricCode)
    : undefined;
  const headerTitle = isLockedMetricMode && selectedMetricCode
    ? formatLockedJournalTitle(selectedMetricCode, matchedLockedMetric?.displayName)
    : 'Nhật ký số đo';

  return (
    <SafeAreaView style={[styles.container, { maxWidth: 600, width: '100%', alignSelf: 'center', backgroundColor: themeColors.canvas }]}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Quay lại" accessibilityRole="button" style={{padding:12}} onPress={() => { if (!live()) return; if (router.canGoBack?.()) router.back(); else router.replace((relationshipId ? '/coaching/' + relationshipId + '/progress' : studentId ? '/coaching' : '/profile') as never); }}><AppIcon name="back" color={themeColors.primary}/></Pressable>
        <Text style={[styles.screenTitle, { color: themeColors.textPrimary }]}>{headerTitle}</Text>
        {!effectiveReadOnly && (
          <Pressable
            testID="add-measurement-btn"
            accessibilityRole="button"
            accessibilityLabel="Nhập số đo cơ thể"
            onPress={() => setIsAddModalOpen(true)}
            style={[styles.btnAdd, { backgroundColor: themeColors.primary }]}>
            <Text style={styles.btnAddText}>+ Nhập số đo</Text>
          </Pressable>
        )}
      </View>
      {studentName ? <Text style={{ paddingHorizontal: 16, color: themeColors.textSecondary }}>{studentName}</Text> : null}
      {/* Header & Metric filter chips */}
      {!isLockedMetricMode && (
        <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
          <Pressable
            testID="filter-all"
            onPress={() => changeFilter(null, showCorrected)}
            style={[
              styles.filterChip,
              {
                backgroundColor: selectedMetricCode === null ? themeColors.primary : themeColors.surface,
                borderColor: selectedMetricCode === null ? themeColors.primary : themeColors.border,
              },
            ]}>
            <Text
              style={[
                styles.filterChipText,
                { color: selectedMetricCode === null ? '#FFFFFF' : themeColors.textPrimary },
              ]}>
              Tất cả
            </Text>
          </Pressable>

          {metrics.map(m => {
            const isSelected = selectedMetricCode === m.code;
            return (
              <Pressable
                key={m.code}
                testID={`filter-${m.code}`}
                onPress={() => changeFilter(m.code, showCorrected)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: isSelected ? themeColors.primary : themeColors.surface,
                    borderColor: isSelected ? themeColors.primary : themeColors.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.filterChipText,
                    { color: isSelected ? '#FFFFFF' : themeColors.textPrimary },
                  ]}>
                  {metricLabel(m.code, m.displayName)}
                </Text>
              </Pressable>
            );
          })}
          </ScrollView>
        </View>
      )}

      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Hiện số đo đã sửa"
        aria-checked={showCorrected}
        accessibilityState={{ checked: showCorrected }}
        // React Native Web handles Enter for switches, but Space only for buttons.
        onKeyDown={Platform.OS === 'web' ? event => {
          const key = event.nativeEvent;
          if (key.key !== ' ') return;
          event.preventDefault();
          if (!('repeat' in key && key.repeat)) changeFilter(selectedMetricCode, !showCorrected);
        } : undefined}
        onPress={() => changeFilter(selectedMetricCode, !showCorrected)}
        style={styles.historyToggle}>
        <Text style={[styles.filterChipText, { color: themeColors.textSecondary }]}>Hiện số đo đã sửa</Text>
        <View style={[styles.switchTrack, { backgroundColor: showCorrected ? themeColors.primary : themeColors.textSecondary }]}>
          <View style={[styles.switchThumb, { alignSelf: showCorrected ? 'flex-end' : 'flex-start' }]} />
        </View>
      </Pressable>

      {/* Main Content Area */}
      {isLoading ? (
        <View testID="measurements-loading" style={styles.centerContainer}>
          <ActivityIndicator size="large" color={themeColors.primary} />
          <Text style={[styles.centerText, { color: themeColors.textSecondary }]}>Đang tải số đo...</Text>
        </View>
      ) : errorMessage ? (
        <View testID="measurements-error" style={styles.centerContainer}>
          <Text style={[styles.errorTitle, { color: themeColors.dangerText }]}>{errorMessage}</Text>
          <Pressable
            testID="measurements-retry-btn"
            onPress={() => {
              setIsLoading(true);
              loadData();
            }}
            style={[styles.btnRetry, { backgroundColor: themeColors.primary }]}>
            <Text style={styles.btnRetryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : measurements.length === 0 ? (
        <View testID="measurements-empty" style={styles.centerContainer}>
          <Text style={[styles.emptyTitle, { color: themeColors.textPrimary }]}>
            {isLockedMetricMode ? 'Chưa có nhật ký số đo này' : viewingStudent ? 'Học viên chưa cập nhật số đo.' : 'Chưa có dữ liệu số đo'}
          </Text>
          {!isLockedMetricMode && !viewingStudent ? (
            <Text style={[styles.centerText, { color: themeColors.textSecondary }]}>
              {hasHiddenRows || selectedMetricCode
                ? 'Không có số đo phù hợp với bộ lọc hiện tại.'
                : 'Hãy ghi nhận số đo đầu tiên để theo dõi tiến độ cơ thể của bạn.'}
            </Text>
          ) : null}
        </View>
      ) : (
        <FlatList
          data={measurements}
          keyExtractor={item => item.id}
          renderItem={renderMeasurementItem}
          contentContainerStyle={styles.listContent}
          ListFooterComponent={nextPage !== null ? <View style={{ gap: spacing.sm }}>
            {moreError ? <Text accessibilityRole="alert" style={[styles.metaText, { color: themeColors.dangerText }]}>Chưa tải được số đo cũ hơn. Các số đo đã tải vẫn được giữ.</Text> : null}
            <AppButton label={moreError ? 'Thử tải số đo cũ hơn' : 'Xem số đo cũ hơn'} variant="secondary" loading={loadingMore} onPress={() => { if (!loadingMore) { setLoadingMore(true); setMoreError(false); void loadData(nextPage); } }} />
          </View> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[themeColors.primary]}
              tintColor={themeColors.primary}
            />
          }
        />
      )}

      {/* Modals */}
      <AddMeasurementModal
        visible={isAddModalOpen}
        metrics={metrics}
        isSubmitting={isSubmittingAdd}
        isDark={isDark}
        onClose={() => setIsAddModalOpen(false)}
        onSubmit={handleAddMeasurement}
      />

      <CorrectMeasurementModal timezone={timezone}
        key={editingMeasurement?.id ?? 'closed'}
        visible={editingMeasurement !== null}
        measurement={editingMeasurement}
        isSubmitting={isSubmittingCorrect}
        isDark={isDark}
        onClose={() => setEditingMeasurement(null)}
        onSubmit={handleCorrectMeasurement}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  screenTitle: {
    flex: 1,
    ...typography.h3,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  historyToggle: {
    minHeight: 44, paddingHorizontal: spacing.md, flexDirection: 'row',
    justifyContent: 'flex-end', alignItems: 'center', gap: spacing.sm,
  },
  switchTrack: { width: 36, height: 22, padding: 3, borderRadius: radius.full },
  switchThumb: { width: 16, height: 16, borderRadius: radius.full, backgroundColor: '#FFFFFF' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
  },
  filterScroll: {
    flex: 1,
    marginRight: spacing.sm,
  },
  filterChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: 1,
    marginRight: spacing.xs,
  },
  filterChipText: {
    ...typography.caption,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  btnAdd: {
    minHeight: 44,
    flexShrink: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnAddText: {
    ...typography.label,
    color: '#FFFFFF',
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  listContent: {
    padding: spacing.md,
  },
  itemCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  itemHeader: {
    flexWrap: 'wrap',
    gap: spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  metricTitle: {
    flexShrink: 1,
    ...typography.h3,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  statusBadgeText: {
    ...typography.caption,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  valueRow: {
    flexWrap: 'wrap',
    gap: spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: spacing.xs,
  },
  itemValue: {
    ...typography.body, fontSize:16,
    fontFamily: fontFamily.bold, fontWeight: '700',
  },
  btnCorrect: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  btnCorrectText: {
    ...typography.label,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    columnGap: spacing.sm,
    alignItems: 'flex-start',
    marginTop: spacing.xs,
  },
  metaText: {
    ...typography.bodySmall,
    flexShrink: 0,
  },
  notesText: {
    ...typography.bodySmall,
    fontFamily: fontFamily.regularItalic, fontWeight: '400', fontStyle: 'italic',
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
  emptyTitle: {
    ...typography.h2,
    fontFamily: fontFamily.bold, fontWeight: '700',
    marginBottom: spacing.xs,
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
