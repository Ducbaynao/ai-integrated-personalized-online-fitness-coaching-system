import { movementLabel, uniqueOptions } from './filterLabels';
import React, { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { AppButton } from '@/design-system/components/AppButton';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { ExerciseCatalogFilters, ExerciseCatalogItem } from '@/types/exercise';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { useExerciseCatalog, useExerciseFilterMetadata } from './exerciseQueries';
import { getExerciseCatalogErrorCopy, isExerciseAccessError } from './exerciseMessages';
import { ExerciseFilterModal } from './components/ExerciseFilterModal';

/** Browse presentation only: the workout picker retains its existing catalog content. */
export function StudentLibraryScreen({ contentBottomInset = 0, onBack }: { contentBottomInset?: number; onBack?: () => void }) {
  const router = useRouter();
  const tabShell = useStudentTabShell();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ExerciseCatalogFilters>({});
  const [filterOpen, setFilterOpen] = useState(false);
  useEffect(() => {
    if (!tabShell) return;
    if (filterOpen) tabShell.acquireSwipeLock('library-filter');
    else tabShell.releaseSwipeLock('library-filter');
    return () => tabShell.releaseSwipeLock('library-filter');
  }, [tabShell, filterOpen]);
  const resolvedBottomInset = tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : contentBottomInset;
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const list = useRef<FlatList<ExerciseCatalogItem>>(null);
  useEffect(() => { const timer = setTimeout(() => setQuery(input.trim()), 350); return () => clearTimeout(timer); }, [input]);
  const requestFilters = useMemo(() => ({ ...filters, query: query || undefined }), [filters, query]);
  const catalog = useExerciseCatalog(requestFilters);
  const metadata = useExerciseFilterMetadata();
  useEffect(() => { list.current?.scrollToOffset({ offset: 0, animated: false }); }, [requestFilters]);
  const items = useMemo(() => [...new Map((catalog.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.id, item])).values()], [catalog.data]);
  const total = catalog.data?.pages[0]?.totalItems;
  const blocked = catalog.isError && isExerciseAccessError(catalog.error);
  const dimensions = [['muscleGroupCodes','Nhóm cơ',metadata.data?.muscleGroups],['equipmentCodes','Thiết bị',metadata.data?.equipment]] as const;
  const chips = Object.entries(filters).flatMap(([key,values]) => Array.isArray(values) ? values.map((value:string) => {
    const names = [...(metadata.data?.muscleGroups ?? []),...(metadata.data?.equipment ?? []),...(metadata.data?.categories ?? []),...(metadata.data?.tags ?? [])];
    const label = key === 'movementPatterns' ? movementLabel(value) : names.find(row => row.code === value)?.name ?? ({BEGINNER:'Cơ bản',INTERMEDIATE:'Trung cấp',ADVANCED:'Nâng cao'} as Record<string,string>)[value] ?? 'Khác';
    return {key,value,label,values};
  }) : []);
  const error = catalog.isError ? getExerciseCatalogErrorCopy(catalog.error) : null;
  const action = (label: string, onPress: () => void) => <Pressable accessibilityRole="button" onPress={onPress} style={styles.retry}><Text style={styles.link}>{label}</Text></Pressable>;
  const header = <View style={styles.header}>
    {onBack ? <AppButton label="Quay lại" icon="back" variant="ghost" onPress={onBack} /> : null}
    <Text style={styles.eyebrow}>KHÁM PHÁ CHUYỂN ĐỘNG</Text>
    <Text accessibilityRole="header" style={styles.title}>Thư viện</Text>
    <Text style={styles.muted}>Tìm bài tập phù hợp với bạn.</Text>
    <View style={styles.searchRow}>
      <View style={styles.searchBox}>
        <TextInput ref={searchInput} testID="library-search" accessibilityLabel="Tìm bài tập" placeholder="Tìm tên bài tập…" value={input} maxLength={120} onChangeText={setInput} onSubmitEditing={() => setQuery(input.trim())} returnKeyType="search" style={styles.input} />
        {input ? <Pressable testID="library-clear" accessibilityRole="button" accessibilityLabel="Xóa từ khóa" style={styles.clear} onPress={() => { setInput(''); setQuery(''); searchInput.current?.focus(); }}><AppIcon name="close" color={palette.textSecondary} size={19} /></Pressable> : null}
      </View>
      <Pressable testID="library-submit" accessibilityRole="button" accessibilityLabel="Tìm kiếm" onPress={() => setQuery(input.trim())} style={styles.searchButton}><AppIcon name="search" color={colors.neutral[0]} /></Pressable>
    </View>
    <View style={styles.filterHeading}><Text style={styles.sectionTitle}>Bộ lọc ({chips.length})</Text>{action('Bộ lọc khác', () => setFilterOpen(true))}</View>
    {dimensions.map(([key,title,options]) => options?.length ? <View key={key}>
      <Text style={styles.muted}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>
        {[{code:'',name:'Tất cả'},...uniqueOptions(options)].map(group => {
          const selected = filters[key] ?? [];
          const active = group.code ? selected.includes(group.code) : selected.length === 0;
          return <Pressable key={group.code} testID={(key === 'muscleGroupCodes' ? 'library-muscle-' : 'library-equipment-') + group.code}
            accessibilityRole="button" accessibilityState={{selected:active}} onPress={() => setFilters(previous => ({...previous,[key]:group.code ? [group.code] : []}))}
            style={[styles.chip, active && styles.activeChip]}><Text style={[styles.chipText,active && styles.activeText]}>{group.name}</Text></Pressable>;
        })}
      </ScrollView>
    </View> : null)}
    {chips.length ? <ScrollView horizontal contentContainerStyle={{gap:8}}>
      {chips.map(({key,label,value,values}) => <Pressable key={key+value} accessibilityRole="button" accessibilityLabel={'Bỏ lọc '+label} style={styles.chip}
        onPress={() => setFilters(previous => ({...previous,[key]:values.filter(item => item!==value)}))}><Text style={styles.chipText}>{label} ×</Text></Pressable>)}
      {action('Xóa lọc',() => setFilters({}))}
    </ScrollView> : null}
    {metadata.isPending ? <Text style={styles.muted}>Đang tải nhóm cơ…</Text> : null}
    {metadata.isError ? action('Không tải được nhóm cơ. Thử lại', () => { void metadata.refetch(); }) : null}
    <Text testID="library-count" accessibilityLiveRegion="polite" style={styles.muted}>{input.trim() !== query ? 'Đang cập nhật tìm kiếm…' : total === undefined || blocked ? 'Danh sách bài tập' : `Đã tải ${items.length} / ${total} bài tập`}</Text>
    {error ? <View accessibilityRole="alert"><Text style={styles.error}>{error.title}. {error.message}</Text>{!blocked ? action('Thử tải lại', () => { void catalog.refetch(); }) : null}</View> : null}
  </View>;
  return <SafeAreaView edges={['top']} style={styles.root}>
    <FlatList ref={list} testID="library-grid" data={blocked ? [] : items} numColumns={2} keyExtractor={item => item.id} columnWrapperStyle={styles.gridRow} contentContainerStyle={[styles.content, { paddingBottom: resolvedBottomInset + spacing.xl }]} keyboardShouldPersistTaps="handled" ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={catalog.isRefetching && !catalog.isFetchingNextPage} onRefresh={() => { void catalog.refetch(); }} tintColor={palette.primary} />}
      renderItem={({ item }) => <Pressable testID={'library-item-' + item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityHint="Mở chi tiết bài tập" onPress={() => router.push({ pathname: '/(app)/exercises/[exerciseId]', params: { exerciseId: item.id } } as never)} style={styles.tile}>
        <View testID={'library-media-' + item.id} style={styles.media} accessibilityLabel="Ảnh bài tập chưa khả dụng"><AppIcon name="exercise" color={colors.brand[300]} size={40} /><Text style={styles.mediaText}>Ảnh chưa khả dụng</Text></View>
        <View style={styles.tileCopy}><Text style={styles.tileName}>{item.name}</Text><Text style={styles.muted}>{item.primaryMuscles.map(muscle => muscle.name).join(' · ') || 'Chưa có nhóm cơ'}</Text></View>
      </Pressable>}
      ListEmptyComponent={catalog.isPending ? <ActivityIndicator testID="library-loading" accessibilityLabel="Đang tải bài tập" color={palette.primary} /> : !error ? <Text style={styles.empty}>Không tìm thấy bài tập. Hãy thử từ khóa hoặc bộ lọc khác.</Text> : undefined}
      onEndReachedThreshold={0.4} onEndReached={() => { if (!blocked && catalog.hasNextPage && !catalog.isFetching && !catalog.isFetchNextPageError) void catalog.fetchNextPage(); }}
      ListFooterComponent={catalog.isFetchingNextPage ? <ActivityIndicator color={palette.primary} /> : catalog.isFetchNextPageError ? action('Tải trang tiếp theo thất bại. Thử lại', () => { void catalog.fetchNextPage(); }) : catalog.hasNextPage ? action('Tải thêm bài tập', () => { if (!catalog.isFetching) void catalog.fetchNextPage(); }) : undefined} />
    {filterOpen ? <ExerciseFilterModal visible search={query} filters={filters} metadata={metadata.data} isLoading={metadata.isPending} isError={metadata.isError} onRetryMetadata={() => { void metadata.refetch(); }} onApply={next => { setFilters(next); setFilterOpen(false); }} onClose={() => setFilterOpen(false)} /> : null}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas }, content: { paddingHorizontal: layout.mobileScreenPadding },
  header: { gap: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.lg },
  eyebrow: { ...typography.caption, color: palette.textSecondary, letterSpacing: 1.6 }, title: { ...typography.h1, fontSize: 32, color: palette.textPrimary },
  muted: { ...typography.bodySmall, color: palette.textSecondary }, searchRow: { flexDirection: 'row', gap: 10 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.border, borderRadius: 14, backgroundColor: palette.surface },
  input: { ...typography.body, flex: 1, minWidth: 0, height: 50, paddingLeft: 14, color: palette.textPrimary }, clear: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  searchButton: { width: 50, height: 50, backgroundColor: palette.primary, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  filterHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, sectionTitle: { ...typography.label, color: palette.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 15, justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }, activeChip: { backgroundColor: palette.primary, borderColor: palette.primary }, chipText: { ...typography.bodySmall, color: palette.textPrimary }, activeText: { color: palette.textOnPrimary },
  gridRow: { gap: 13, marginBottom: 13 }, tile: { flex: 1, maxWidth: '50%', borderRadius: 16, overflow: 'hidden', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  media: { height: 130, backgroundColor: palette.brandSoft, alignItems: 'center', justifyContent: 'center', gap: 8 }, mediaText: { ...typography.caption, color: palette.textSecondary }, tileCopy: { padding: 12, gap: 5 }, tileName: { ...typography.label, color: palette.textPrimary },
  retry: { minHeight: 44, justifyContent: 'center' }, link: { ...typography.bodySmall, color: palette.primary }, error: { ...typography.bodySmall, color: palette.dangerText }, empty: { ...typography.body, paddingVertical: 30, color: palette.textSecondary },
});
