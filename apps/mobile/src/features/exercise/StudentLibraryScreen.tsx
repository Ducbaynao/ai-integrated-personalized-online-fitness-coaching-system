import { SafeAreaView, ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { ExerciseImage } from './components/ExerciseImage';
import { MuscleStrip } from './components/MuscleStrip';
import { visibleExerciseFilters } from './filterLabels';
import React, { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions, RefreshControl, StyleSheet } from 'react-native';

import { useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';

import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { ExerciseCatalogFilters, ExerciseCatalogItem } from '@/types/exercise';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { useExerciseCatalog, useExerciseFilterMetadata } from './exerciseQueries';
import { getExerciseCatalogErrorCopy, isExerciseAccessError } from './exerciseMessages';
import { ExerciseFilterModal } from './components/ExerciseFilterModal';

/** Browse presentation only: the workout picker retains its existing catalog content. */
export function StudentLibraryScreen({ contentBottomInset = 0, onBack, planner }: { planner?:Record<string,string>; contentBottomInset?: number; onBack?: () => void }) {
  const router = useRouter();
  const low = useWindowDimensions().height <= 540;
  const tabShell = useTabCommands();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [storedFilters, setFilters] = useState<ExerciseCatalogFilters>({});
  const filters = useMemo(() => visibleExerciseFilters(storedFilters), [storedFilters]);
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
  const chips = (['muscleGroupCodes', 'equipmentCodes'] as const).flatMap(key => {
    const names = key === 'equipmentCodes' ? metadata.data?.equipment : metadata.data?.muscleGroups;
    const values = filters[key] ?? [];
    return values.map(value => ({key, value, values, label: names?.find(row => row.code === value)?.name ?? 'Khác'}));
  });
  const error = catalog.isError ? getExerciseCatalogErrorCopy(catalog.error) : null;
  const action = (label: string, onPress: () => void) => <Pressable accessibilityRole="button" onPress={onPress} style={styles.retry}><Text style={styles.link}>{label}</Text></Pressable>;
  const header = <View style={[styles.header,low && {gap:3,paddingVertical:2}]}>
    <View style={{flexDirection:'row',alignItems:'center',minHeight:44}}>
      {onBack ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={onBack} style={{width:44,height:44,justifyContent:'center'}}><AppIcon name="back" color={palette.primary} /></Pressable> : null}
      <Text accessibilityRole="header" style={styles.title}>Thư viện bài tập</Text>
    </View>
    <View style={styles.searchRow}>
      <View style={styles.searchBox}>
        <TextInput ref={searchInput} testID="library-search" accessibilityLabel="Tìm bài tập" placeholder="Tìm tên bài tập…" value={input} maxLength={120} onChangeText={setInput} onSubmitEditing={() => setQuery(input.trim())} returnKeyType="search" style={styles.input} />
        {input ? <Pressable testID="library-clear" accessibilityRole="button" accessibilityLabel="Xóa từ khóa" style={styles.clear} onPress={() => { setInput(''); setQuery(''); searchInput.current?.focus(); }}><AppIcon name="close" color={palette.textSecondary} size={19} /></Pressable> : null}
      </View>
      <Pressable testID="library-filter" accessibilityRole="button" accessibilityLabel="Bộ lọc bài tập"
        accessibilityState={{expanded:filterOpen}} accessibilityValue={{text:chips.length + ' điều kiện'}}
        onPress={() => setFilterOpen(true)} style={styles.filter}>
        <AppIcon name="filter" color={palette.primary} />
        {chips.length > 0 && <Text style={styles.count}>{chips.length}</Text>}
      </Pressable>
    </View>

    <MuscleStrip groups={metadata.data?.muscleGroups} filters={filters} onChange={setFilters} />
    {chips.length && !low ? <ScrollView horizontal contentContainerStyle={{gap:8}}>
      {chips.map(({key,label,value,values}) => <Pressable key={key+value} accessibilityRole="button" accessibilityLabel={'Bỏ lọc '+label} style={styles.chip}
        onPress={() => setFilters(previous => ({...previous,[key]:values.filter(item => item!==value)}))}><Text style={styles.chipText}>{label} ×</Text></Pressable>)}
      {action('Xóa lọc',() => setFilters({}))}
    </ScrollView> : null}
    {metadata.isPending ? <Text style={styles.muted}>Đang tải nhóm cơ…</Text> : null}
    {metadata.isError ? action('Không tải được nhóm cơ. Thử lại', () => { void metadata.refetch(); }) : null}
    <Text testID="library-count" accessibilityLiveRegion="polite" style={styles.muted}>{input.trim() !== query ? 'Đang cập nhật tìm kiếm…' : total === undefined || blocked ? 'Danh sách bài tập' : `${total} bài tập`}</Text>
    {error ? <View accessibilityRole="alert"><Text style={styles.error}>{error.title}. {error.message}</Text>{!blocked ? action('Thử tải lại', () => { void catalog.refetch(); }) : null}</View> : null}
  </View>;
  return <SafeAreaView edges={['top']} style={styles.root}>
    <FlatList ref={list} initialNumToRender={6} maxToRenderPerBatch={5} windowSize={7} testID="library-grid" data={blocked ? [] : items} numColumns={1} keyExtractor={item => item.id} contentContainerStyle={[styles.content, { paddingBottom: resolvedBottomInset + spacing.xl }]} keyboardShouldPersistTaps="handled" ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={catalog.isRefetching && !catalog.isFetchingNextPage} onRefresh={() => { void catalog.refetch(); }} tintColor={palette.primary} />}
      renderItem={({ item }) => <Pressable testID={'library-item-' + item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityHint="Mở chi tiết bài tập" onPress={() => router.push({ pathname: '/(app)/exercises/[exerciseId]', params: { ...planner,exerciseId: item.id } } as never)} style={styles.tile}>
        <View testID={'library-media-' + item.id} accessibilityLabel={item.mediaAvailable ? 'Ảnh minh họa ' + item.name : 'Ảnh bài tập chưa khả dụng'}><ExerciseImage exerciseId={item.id} name={item.name} available={item.mediaAvailable} compact /></View>
        <View style={styles.tileCopy}><Text numberOfLines={2} style={styles.tileName}>{item.name}</Text><Text numberOfLines={2} style={styles.muted}>{[...item.primaryMuscles, ...(item.equipment ?? [])].map(row => row.name).join(' · ') || 'Chưa có nhóm cơ'}</Text></View>
        <Text style={styles.muted}>›</Text>
      </Pressable>}
      ListEmptyComponent={catalog.isPending ? <ActivityIndicator testID="library-loading" accessibilityLabel="Đang tải bài tập" color={palette.primary} /> : !error ? <Text style={styles.empty}>Không tìm thấy bài tập. Hãy thử từ khóa hoặc bộ lọc khác.</Text> : undefined}
      onEndReachedThreshold={0.4} onEndReached={() => { if (!blocked && catalog.hasNextPage && !catalog.isFetching && !catalog.isFetchNextPageError) void catalog.fetchNextPage(); }}
      ListFooterComponent={catalog.isFetchingNextPage ? <ActivityIndicator color={palette.primary} /> : catalog.isFetchNextPageError ? action('Tải trang tiếp theo thất bại. Thử lại', () => { void catalog.fetchNextPage(); }) : catalog.hasNextPage ? action('Tải thêm bài tập', () => { if (!catalog.isFetching) void catalog.fetchNextPage(); }) : undefined} />
    {filterOpen ? <ExerciseFilterModal visible search={query} filters={filters} metadata={metadata.data} isLoading={metadata.isPending} isError={metadata.isError} onRetryMetadata={() => { void metadata.refetch(); }} onApply={next => { setFilters(next); setFilterOpen(false); }} onClose={() => setFilterOpen(false)} /> : null}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  filter: {minWidth:48,minHeight:48,borderRadius:16,backgroundColor:palette.surface,alignItems:'center',justifyContent:'center'},
  count: {position:'absolute',top:0,right:0,minWidth:18,borderRadius:10,textAlign:'center',fontSize:12,color:palette.surface,backgroundColor:palette.primary},
  root: { flex: 1, backgroundColor: palette.canvas }, content: { paddingHorizontal: layout.mobileScreenPadding },
  header: { gap: 8, paddingVertical: 8 },
  eyebrow: { ...typography.caption, color: palette.textSecondary, letterSpacing: 1.6 }, title: { ...typography.h2, flex: 1, color: palette.textPrimary },
  muted: { ...typography.bodySmall, color: palette.textSecondary }, searchRow: { flexDirection: 'row', gap: 10 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.border, borderRadius: 14, backgroundColor: palette.surface },
  input: { ...typography.body, flex: 1, minWidth: 0, height: 50, paddingLeft: 14, color: palette.textPrimary }, clear: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  searchButton: { width: 50, height: 50, backgroundColor: palette.primary, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  filterHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, sectionTitle: { ...typography.label, color: palette.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 15, justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }, activeChip: { backgroundColor: palette.primary, borderColor: palette.primary }, chipText: { ...typography.bodySmall, color: palette.textPrimary }, activeText: { color: palette.textOnPrimary },
  tile: { flexDirection:'row', alignItems:'center', marginBottom:8, padding:8, borderRadius: 16, overflow: 'hidden', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  tileCopy: { flex:1, paddingHorizontal: 10, gap: 4 }, tileName: { ...typography.label, color: palette.textPrimary },
  retry: { minHeight: 44, justifyContent: 'center' }, link: { ...typography.bodySmall, color: palette.primary }, error: { ...typography.bodySmall, color: palette.dangerText }, empty: { ...typography.body, paddingVertical: 30, color: palette.textSecondary },
});
