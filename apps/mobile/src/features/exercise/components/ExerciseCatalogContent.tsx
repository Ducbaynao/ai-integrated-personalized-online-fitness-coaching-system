import {getAuthSessionBinding} from '@/services/apiClient';
import { visibleExerciseFilters } from '../filterLabels';
import React, { ReactElement, ReactNode, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { iconSize, layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ExerciseCatalogFilters, ExerciseCatalogItem, ExerciseFilterMetadata } from '@/types/exercise';
import { useExerciseCatalog, useExerciseFilterMetadata } from '../exerciseQueries';
import {
  getExerciseCatalogErrorCopy,
  isExerciseAccessError,
} from '../exerciseMessages';
import { ExerciseFilterModal } from './ExerciseFilterModal';
import {AppButton} from '@/design-system/components/AppButton';
import { SearchAndFilterBar } from './SearchAndFilterBar';

type ArrayFilterKey = 'muscleGroupCodes' | 'equipmentCodes';
const FILTER_LABELS = { muscleGroupCodes: 'Nhóm cơ', equipmentCodes: 'Dụng cụ' };
let recentScope='';
let recentItems:ExerciseCatalogItem[]=[];
export function rememberExercise(item:ExerciseCatalogItem) {
  const binding=getAuthSessionBinding();
  const scope=JSON.stringify([binding.authEpoch,binding.capabilityEpoch]);
  if(scope!==recentScope)recentItems=[];
  recentScope=scope;
  recentItems=[item,...recentItems.filter(x=>x.id!==item.id)].slice(0,20);
}

function optionName(metadata: ExerciseFilterMetadata | undefined, key: ArrayFilterKey, code: string) {
  const options = key === 'equipmentCodes' ? metadata?.equipment : metadata?.muscleGroups;
  return options?.find(option => option.code === code)?.name ?? code;
}

function hasFilters(filters: ExerciseCatalogFilters): boolean {
  return Object.values(filters).some((values) => Array.isArray(values) && values.length > 0);
}

function CatalogSkeleton({ colors }: { colors: ReturnType<typeof getSemanticColors> }) {
  return (
    <View
      testID="exercise-catalog-loading"
      accessibilityRole="progressbar"
      accessibilityLabel="Đang tải thư viện bài tập"
      style={styles.skeletonList}>
      {[0, 1, 2].map((item) => (
        <View
          key={item}
          style={[styles.skeletonCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.skeletonMedia, { backgroundColor: colors.surfaceSubtle }]} />
          <View style={styles.skeletonContent}>
            <View style={[styles.skeletonLineWide, { backgroundColor: colors.surfaceSubtle }]} />
            <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceSubtle }]} />
            <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceSubtle }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export interface ExerciseCatalogContentProps {
  title: string;
  subtitle?: string;
  backLabel: string;
  inputRef?:React.Ref<React.ComponentRef<typeof import('react-native').TextInput>>;
  embedded?:boolean;
  initialSearch?:string;
  onSearch?:(query:string)=>void;
  excluded?:readonly string[];
  manual?:(name:string)=>void;
  plannerHeader?:ReactNode;
  headerMode?: 'stacked' | 'compact-inline';
  onBack: () => void;
  renderExercise: (exercise: ExerciseCatalogItem, isDark: boolean) => ReactElement | null;
  listExtraData?: unknown;
  bottomContent?: ReactNode | ((state: { interactionDisabled: boolean }) => ReactNode);
  contentBottomInset?: number;
}

export function ExerciseCatalogContent({
  title,
  subtitle,
  backLabel,
  plannerHeader, inputRef, embedded, excluded, manual, initialSearch='', onSearch,
  headerMode = 'stacked',
  onBack,
  renderExercise,
  listExtraData,
  bottomContent,
  contentBottomInset = 0,
}: ExerciseCatalogContentProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = getSemanticColors(isDark);
  const [recent,setRecent]=useState(false);
  const [section,setSection]=useState<ArrayFilterKey>();
  const [search, setSearch] = useState(initialSearch);
  const [storedFilters, setFilters] = useState<ExerciseCatalogFilters>({});
  const filters = useMemo(() => visibleExerciseFilters(storedFilters), [storedFilters]);
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 350);
  const queryFilters = useMemo(
    () => ({ ...filters, ...(debouncedSearch.trim() ? { query: debouncedSearch } : {}) }),
    [debouncedSearch, filters]
  );
  const catalog = useExerciseCatalog(queryFilters);
  const metadata = useExerciseFilterMetadata();
  const results = useMemo(() => catalog.data?.pages.flatMap((page) => page.items) ?? [], [catalog.data]);

  const binding=getAuthSessionBinding();
  const history=recentScope===JSON.stringify([binding.authEpoch,binding.capabilityEpoch])?recentItems:[];
  const ids=history.map(item=>item.id);
  const recentOnly=recent && !debouncedSearch.trim() && !Object.values(filters).some(value=>value?.length);
  const exercises=(recentOnly?history:results).filter(item=>!excluded?.includes(item.id) && (!recent || ids.includes(item.id)));
  if(recent)exercises.sort((x,y)=>ids.indexOf(x.id)-ids.indexOf(y.id));
  const chips = useMemo(
    () =>
      (Object.entries(filters) as [ArrayFilterKey, readonly string[]][]).flatMap(([key, values]) =>
        (values ?? []).map((value) => ({
          key: `${key}:${value}`,
          label: `${FILTER_LABELS[key]}: ${optionName(metadata.data, key, value)}`,
        }))
      ),
    [filters, metadata.data]
  );

  const removeChip = (chipKey: string) => {
    const separator = chipKey.indexOf(':');
    const key = chipKey.slice(0, separator) as ArrayFilterKey;
    const value = chipKey.slice(separator + 1);
    setFilters((current) => ({
      ...current,
      [key]: ((current[key] ?? []) as readonly string[]).filter((item) => item !== value),
    }));
  };

  const clearSearchAndFilters = () => {
    setRecent(false);
    setSearch('');
    setFilters({});
  };

  const loadMore = () => {
    if (catalog.hasNextPage && !catalog.isFetchingNextPage) {
      catalog.fetchNextPage().catch(() => {});
    }
  };

  const isNoResult = Boolean(debouncedSearch.trim()) || hasFilters(filters);
  const errorCopy = getExerciseCatalogErrorCopy(catalog.error);
  const accessError = isExerciseAccessError(catalog.error);

  const header = (
    <View testID="exercise-catalog-header" style={[styles.headerContent,!!plannerHeader && {paddingVertical:0,gap:3}]}>
      {embedded ? null : plannerHeader ?? (headerMode === 'compact-inline' ? (
        <View style={styles.inlineHeaderRow}>
          <Pressable
            testID="exercise-catalog-back"
            accessibilityRole="button"
            accessibilityLabel={backLabel || 'Quay lại'}
            onPress={onBack}
            style={styles.inlineBackButton}>
            <AppIcon name="back" size={iconSize.medium} color={colors.primary} />
          </Pressable>
          <Text accessibilityRole="header" style={[styles.inlineTitle, { color: colors.textPrimary }]}>
            {title}
          </Text>
        </View>
      ) : (
        <View style={styles.titleRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            onPress={onBack}
            style={styles.backButton}>
            <Text style={[styles.backText, { color: colors.primary }]}>‹ {backLabel}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
            {title}
          </Text>
          {subtitle ? <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
        </View>
      ))}
      <SearchAndFilterBar inputRef={inputRef}
        value={search}
        onChangeText={text=>{setSearch(text);onSearch?.(text);}}
        onOpenFilters={() => {setSection(undefined);setFilterModalVisible(true);}}
        filtersExpanded={filterModalVisible}
        filterCount={chips.length}
        chips={chips}
        onRemoveChip={removeChip}
        colors={colors}
      />

      <View style={{flexDirection:'row',gap:5}}>
        {(['recent','muscleGroupCodes','equipmentCodes'] as const).map(key=>{
          const selected=key==='recent'?recent:!!filters[key]?.length;
          return <Pressable key={key} accessibilityRole="button" accessibilityState={{selected}}
            style={{flex:1,minHeight:44,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:selected?colors.brandSoft:colors.surfaceSubtle}}
            onPress={()=>{if(key==='recent')setRecent(!recent);else{setSection(key);setFilterModalVisible(true);}}}>
            <Text style={{fontSize:13,color:selected?colors.primary:colors.textPrimary}}>{selected?'✓ ':''}{key==='recent'?'Gần đây':FILTER_LABELS[key]}</Text>
          </Pressable>;
        })}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      {chips.length ? <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={() => setFilters({})}><Text style={{color:colors.primary}}>Xóa lọc ({chips.length})</Text></Pressable> : null}
      {!plannerHeader && !accessError && catalog.data?.pages[0]?.totalItems !== undefined ? <Text style={{color:colors.textSecondary}}>{catalog.data.pages[0].totalItems} bài tập</Text> : null}
      </View>
      {catalog.isRefetchError && exercises.length > 0 && !catalog.isFetchNextPageError && !accessError && (
        <View
          testID="exercise-background-error"
          accessibilityRole="alert"
          style={[styles.warning, { backgroundColor: colors.warningSurface }]}>
          <Text style={[styles.warningText, { color: colors.warningText }]}>
            Không thể cập nhật dữ liệu mới. Danh sách gần nhất vẫn được giữ lại.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Thử cập nhật lại danh sách"
            accessibilityHint="Tải lại dữ liệu mới nhất"
            onPress={() => catalog.refetch()}>
            <Text style={[styles.warningAction, { color: colors.warningText }]}>Thử lại</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  const filterModal = filterModalVisible ? (
    <ExerciseFilterModal
      section={section} visible={filterModalVisible}
      search={debouncedSearch} filters={filters}
      metadata={metadata.data}
      isLoading={metadata.isPending}
      isError={metadata.isError}
      onRetryMetadata={() => metadata.refetch()}
      onApply={(next) => {
        setFilters(next);
        setFilterModalVisible(false);
      }}
      onClose={() => setFilterModalVisible(false)}
      isDark={isDark}
    />
  ) : null;
  const renderBottomContent = (interactionDisabled: boolean) =>
    typeof bottomContent === 'function' ? bottomContent({ interactionDisabled }) : bottomContent;

  if (embedded) return <View style={{gap:5}}>
    {header}
    {catalog.isPending ? <ActivityIndicator/> : catalog.isError ? <Pressable accessibilityRole="button" style={{minHeight:44}}
      onPress={()=>void catalog.refetch()}><Text>{errorCopy.title} · Thử lại</Text></Pressable> :
      exercises.length ? exercises.map(item=><React.Fragment key={item.id}>{renderExercise(item,isDark)}</React.Fragment>) :
        <Text>{recent?'Chưa có bài gần đây':results.length?'Đã chọn hết bài trong trang này':'Không tìm thấy bài tập phù hợp'}</Text>}
    {!recentOnly && catalog.hasNextPage && !accessError && <Pressable accessibilityRole="button" style={{minHeight:44}} onPress={loadMore}>
      <Text style={{color:colors.primary}}>Xem thêm bài tập</Text></Pressable>}
    {manual && !accessError && !catalog.isPending && !exercises.length && !!search.trim() && <AppButton label={'Tự nhập “'+search.trim()+'”'} variant="secondary" onPress={()=>manual(search.trim())}/>}
    {filterModal}
  </View>;

  if (catalog.isPending) {
    return (
      <SafeAreaView edges={plannerHeader?[]:undefined} style={[styles.container, { backgroundColor: plannerHeader?colors.surface:colors.canvas }]}>
        <View testID="exercise-catalog-standalone-header" style={styles.standaloneHeader}>
          {header}
        </View>
        <CatalogSkeleton colors={colors} />
        {renderBottomContent(true)}
        {filterModal}
      </SafeAreaView>
    );
  }

  if (catalog.isError && (exercises.length === 0 || accessError)) {
    return (
      <SafeAreaView edges={plannerHeader?[]:undefined} style={[styles.container, { backgroundColor: plannerHeader?colors.surface:colors.canvas }]}>
        <View testID="exercise-catalog-standalone-header" style={styles.standaloneHeader}>
          {header}
        </View>
        <View
          testID="exercise-catalog-error"
          accessibilityRole="alert"
          style={[styles.centerState, styles.standaloneCenterState]}>
          <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>{errorCopy.title}</Text>
          <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{errorCopy.message}</Text>
          {!accessError && (
            <Pressable
              testID="retry-exercise-catalog"
              accessibilityRole="button"
              accessibilityLabel="Thử tải lại thư viện bài tập"
              accessibilityHint="Gửi lại yêu cầu tải danh sách bài tập"
              onPress={() => catalog.refetch()}
              style={[styles.primaryButton, { backgroundColor: colors.primary }]}>
              <Text style={[styles.buttonText, { color: colors.textOnPrimary }]}>Thử lại</Text>
            </Pressable>
          )}
        </View>
        {renderBottomContent(true)}
        {filterModal}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={plannerHeader?[]:undefined} style={[styles.container, { backgroundColor: plannerHeader?colors.surface:colors.canvas }]}>
      {plannerHeader && <View style={styles.standaloneHeader}>{header}</View>}
      <FlatList
        testID="exercise-catalog-list"
        data={exercises}
        extraData={listExtraData}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => renderExercise(item, isDark)}
        ItemSeparatorComponent={plannerHeader?undefined:() => <View style={styles.separator} />}
        ListHeaderComponent={plannerHeader?undefined:header}
        keyboardShouldPersistTaps={plannerHeader?'handled':undefined}
        contentContainerStyle={[
          styles.listContent,
          contentBottomInset > 0 ? { paddingBottom: contentBottomInset } : null,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={catalog.isRefetching && !catalog.isFetchingNextPage}
            onRefresh={() => { void catalog.refetch(); }}
            tintColor={colors.primary}
          />
        }
        onEndReached={recentOnly?undefined:loadMore}
        onEndReachedThreshold={0.35}
        ListEmptyComponent={
          <View testID={isNoResult ? 'exercise-no-results' : 'exercise-empty-catalog'} style={styles.centerState}>
            <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
              {isNoResult ? 'Không tìm thấy bài tập phù hợp' : 'Thư viện chưa có bài tập'}
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              {isNoResult
                ? 'Thử thay đổi từ khóa hoặc xóa bớt bộ lọc.'
                : 'Nội dung bài tập sẽ xuất hiện tại đây khi được cập nhật.'}
            </Text>
            {isNoResult && (
              <Pressable
                testID="clear-search-and-filters"
                accessibilityRole="button"
                accessibilityLabel="Xóa tìm kiếm và toàn bộ bộ lọc"
                onPress={clearSearchAndFilters}
                style={[styles.secondaryButton, { borderColor: colors.primary }]}>
                <Text style={[styles.buttonText, { color: colors.primary }]}>Xóa tìm kiếm và bộ lọc</Text>
              </Pressable>
            )}
          </View>
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {catalog.isFetchingNextPage && (
              <ActivityIndicator
                testID="exercise-load-more-indicator"
                accessibilityRole="progressbar"
                accessibilityLabel="Đang tải thêm bài tập"
                color={colors.primary}
              />
            )}
            {catalog.isFetchNextPageError && (
              <View testID="exercise-load-more-error" accessibilityRole="alert" style={styles.loadMoreError}>
                <Text style={[styles.stateBody, { color: colors.dangerText }]}>Không thể tải thêm bài tập.</Text>
                <Pressable
                  testID="retry-load-more"
                  accessibilityRole="button"
                  accessibilityLabel="Thử tải thêm bài tập"
                  accessibilityHint="Gửi lại yêu cầu tải trang bài tập tiếp theo"
                  onPress={loadMore}
                  style={[styles.secondaryButton, { borderColor: colors.primary }]}>
                  <Text style={[styles.buttonText, { color: colors.primary }]}>Thử lại</Text>
                </Pressable>
              </View>
            )}
          </View>
        }
      />
      {renderBottomContent(false)}
      {filterModal}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { paddingHorizontal: layout.mobileScreenPadding, paddingBottom: spacing.xxl },
  headerContent: { paddingVertical: spacing.sm, gap: spacing.sm },
  standaloneHeader: { paddingHorizontal: layout.mobileScreenPadding },
  titleRow: { gap: spacing.xs },
  inlineHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inlineBackButton: {
    minWidth: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineTitle: { ...typography.h2, flex: 1 },
  backButton: { minHeight: layout.minimumTouchTarget, alignSelf: 'flex-start', justifyContent: 'center' },
  backText: { ...typography.label },
  title: { ...typography.h2 },
  subtitle: { ...typography.bodySmall },
  separator: { height: spacing.md },
  warning: { borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  warningText: { ...typography.bodySmall },
  warningAction: { ...typography.label, textDecorationLine: 'underline' },
  centerState: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
  standaloneCenterState: { paddingHorizontal: spacing.xl },
  stateTitle: { ...typography.h3, textAlign: 'center' },
  stateBody: { ...typography.bodySmall, textAlign: 'center' },
  primaryButton: {
    minHeight: layout.minimumTouchTarget,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { ...typography.label },
  footer: { minHeight: spacing.xxl * 2, alignItems: 'center', justifyContent: 'center' },
  loadMoreError: { alignItems: 'center', gap: spacing.sm },
  skeletonList: { paddingHorizontal: layout.mobileScreenPadding, gap: spacing.md, flex: 1 },
  skeletonCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
  },
  skeletonMedia: { width: 88, height: 88, borderRadius: radius.md },
  skeletonContent: { flex: 1, gap: spacing.sm, justifyContent: 'center' },
  skeletonLineWide: { height: 20, width: '85%', borderRadius: radius.sm },
  skeletonLine: { height: 14, width: '65%', borderRadius: radius.sm },
});
