import { useMotion } from '@/design-system/feedback';
import { SafeAreaView, ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View, AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Animated, Platform, StyleSheet, useWindowDimensions } from 'react-native';

import { AppIcon, type AppIconName } from '@/design-system/components/AppIcon';
import { lightSemanticColors as color } from '@/design-system/tokens/colors';
import { getAuthSessionBinding, request } from '@/services/apiClient';
import { agentQa } from '@/services/agentQa';
import type { AiConversationSummary as Conversation } from '@/types/aiAgent';
import { ApiError } from '@/types/auth';

type Props = {
  visible: boolean;
  items: Conversation[];
  activeId: string | null;
  loading: boolean;
  loadingMore: boolean;
  busy: boolean;
  hasDraft?: boolean;
  error: string | null;
  hasMore: boolean;
  onNew: () => void;
  onClose: () => void;
  onRetry: () => void;
  onMore: () => void;
  onSelect: (item: Conversation) => void;
  onUpdated: (item: Conversation) => void;
  onRemoved: (id: string) => void;
};

type Change = { pinned: boolean } | { title: string } | { archived: boolean } | 'delete';
type Page = 'list' | 'actions' | 'rename' | 'delete';

function clean(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
}

function localDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

const headings = ['Đã ghim', 'Hôm nay', 'Hôm qua', '7 ngày trước', '30 ngày trước', 'Cũ hơn'];

function groupHistory(items: Conversation[], query: string, archived: boolean) {
  const groups = headings.map(() => [] as Conversation[]);
  const today = localDay(new Date());
  const needle = clean(query);
  for (const item of items) {
    if (archived !== (item.status === 'ARCHIVED') || !clean(item.title || '').includes(needle)) continue;
    const age = today - localDay(new Date(item.updatedAt));
    const index = item.pinned ? 0 : age <= 0 ? 1 : age === 1 ? 2 : age <= 7 ? 3 : age <= 30 ? 4 : 5;
    groups[index].push(item);
  }
  return groups;
}

function Action({ icon, label, onPress, disabled, danger, testID }: {
  icon: AppIconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; testID?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    testID={testID} disabled={disabled} style={({ pressed }) => [styles.action, pressed && styles.tint, disabled && styles.dim]}>
    <AppIcon name={icon} color={danger ? color.dangerPressed : color.textPrimary} size={20} />
    <Text style={[styles.body, styles.grow, danger && styles.danger]}>{label}</Text>
  </Pressable>;
}

// Unmount the transient search, editor and pending requests whenever the session closes.
export function ChatHistoryDrawer(props: Props) {
  return props.visible ? <DrawerContent {...props} /> : null;
}

function DrawerContent({
  items, activeId, busy, hasDraft, loading, loadingMore, error, hasMore,
  onNew, onSelect, onClose, onUpdated, onRemoved, onMore, onRetry,
}: Props) {
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState<Page>('list');
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const selected = items.find(item => item.conversationId === id);
  const locked = activeId === id && (busy || hasDraft);
  const operation = useRef<AbortController | null>(null);
  const [session] = useState(getAuthSessionBinding);
  const groups = useMemo(() => groupHistory(items, query, archived), [items, query, archived]);
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(width * 0.89, 390);
  const motion = useMotion();
  const [slide] = useState(() => new Animated.Value(motion ? -drawerWidth : 0));
  useEffect(() => () => { operation.current?.abort(); }, []);
  useEffect(() => {
    if (!motion) { slide.setValue(0); return; }
    const animation = Animated.timing(slide, {
      toValue: 0, duration: 185, useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => { animation.stop(); };
  }, [slide, motion]);

  const show = (next: Page) => { setPage(next); setFailure(''); };
  const back = () => {
    if (saving) return;
    if (page === 'list' || !selected) onClose();
    else show(page === 'actions' ? 'list' : 'actions');
  };

  const change = async (update: Change) => {
    if (agentQa || !selected || operation.current || (locked && (update === 'delete' || 'archived' in update))) return;
    const controller = new AbortController();
    operation.current = controller;
    const current = () => {
      const binding = getAuthSessionBinding();
      return !controller.signal.aborted && binding.authEpoch === session.authEpoch &&
        binding.capabilityEpoch === session.capabilityEpoch;
    };
    setSaving(true);
    setFailure('');
    try {
      const path = '/ai/conversations/' + encodeURIComponent(selected.conversationId);
      const scope = {
        signal: controller.signal, retryOn401: false, expectedAuthEpoch: session.authEpoch,
        expectedCapabilityEpoch: session.capabilityEpoch, shouldContinue: current,
      };
      if (update === 'delete') {
        await request<void>(path, { method: 'DELETE', ...scope });
        if (current()) onRemoved(id);
      } else {
        const item = await request<Conversation>(path, { method: 'PATCH', body: update, ...scope });
        if (item?.conversationId !== id) throw new Error('Unexpected conversation');
        if (current()) {
          onUpdated(item);
          if ('archived' in update && update.archived && activeId === id) onNew();
          if ('archived' in update && !update.archived) setArchived(false);
        }
      }
      if (current()) show('list');
    } catch (err) {
      if (current()) setFailure(err instanceof ApiError && err.status === 409
        ? 'Cuộc trò chuyện vẫn đang xử lý. Hãy thử lại sau.'
        : 'Chưa thể xác nhận thay đổi. Hãy mở lại lịch sử để kiểm tra.');
    } finally {
      if (current()) setSaving(false);
      operation.current = null;
    }
  };

  const list = page === 'list' || !selected;
  const heading = list ? 'Lịch sử trò chuyện' : page === 'rename' ? 'Đổi tên' :
    page === 'delete' ? 'Xóa khỏi lịch sử?' : 'Tùy chọn';
  const active = selected?.status === 'ACTIVE';
  const rename = () => { if (title.trim()) void change({ title: title.trim() }); };

  return <Modal visible transparent animationType="fade" onRequestClose={back}>
    <View style={styles.backdrop}>
      <Pressable accessible={false} onPress={back} style={StyleSheet.absoluteFill} />
      <AnimatedView accessibilityViewIsModal style={[styles.panel, { width: drawerWidth, transform: [{ translateX: slide }] }]}>
        <SafeAreaView style={styles.grow} edges={['top', 'bottom', 'left']}>
          <KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={[styles.heading, styles.grow]}>{heading}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={list ? 'Đóng menu hoặc xác nhận ChatGiHiHi' : 'Quay lại'}
                style={styles.icon} onPress={back} disabled={saving}>
                <AppIcon name={list ? 'close' : 'back'} size={22} color={color.textPrimary} />
              </Pressable>
            </View>
            {list ? <>
              <View style={styles.search}>
                <AppIcon name="search" size={20} color={color.textSecondary} />
                <TextInput value={query} onChangeText={setQuery} placeholder="Tìm theo tên" accessibilityLabel="Tìm theo tên"
                  autoCorrect={false} placeholderTextColor={color.textSecondary} style={[styles.input, styles.grow]} />
                {!!query && <Pressable style={styles.icon} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Xóa từ khóa">
                  <AppIcon name="close" size={18} color={color.textSecondary} />
                </Pressable>}
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                <Pressable testID="chatbot-menu-new" accessibilityLabel="Tạo cuộc trò chuyện mới từ menu" accessibilityRole="button"
                  style={[styles.action, styles.tint]} onPress={onNew}>
                  <AppIcon name="compose" color={color.primary} size={21} />
                  <Text style={[styles.link, styles.grow]}>Cuộc trò chuyện mới</Text>
                </Pressable>
                {!agentQa && <Action icon={archived ? 'back' : 'history'} label={archived ? 'Quay lại danh sách' : 'Đã lưu trữ'}
                  onPress={() => { setQuery(''); setArchived(value => !value); }} />}
                {loading ? <View style={styles.action}><ActivityIndicator color={color.primary} />
                  <Text style={[styles.note, styles.grow]}>Đang tải lịch sử trò chuyện...</Text></View>
                  : error ? <><Text accessibilityRole="alert" style={styles.danger}>{error}</Text>
                    <Action testID="chatbot-history-retry" icon="refresh" label="Thử tải lại lịch sử trò chuyện" onPress={onRetry} /></>
                  : <>
                    {groups.every(group => !group.length) &&
                      <Text testID="chatbot-history-empty" style={styles.note}>{query.trim() ? 'Không tìm thấy trong danh sách đã tải.' :
                        archived ? 'Chưa có cuộc trò chuyện lưu trữ' : 'Chưa có cuộc trò chuyện'}</Text>}
                    {groups.map((group, index) => group.length ? <View key={headings[index]}>
                      <Text style={styles.group}>{headings[index]}</Text>
                      {group.map(item => {
                        const name = item.title?.trim() || 'Cuộc trò chuyện mới';
                        const isActive = item.conversationId === activeId;
                        const options = () => { setId(item.conversationId); setTitle(name); show('actions'); };
                        return <View key={item.conversationId} style={[styles.row, isActive && styles.tint]}>
                          <Pressable testID={'chatbot-history-item-' + item.conversationId} accessibilityRole="button"
                            accessibilityLabel={(archived ? 'Tùy chọn lưu trữ: ' : 'Mở cuộc trò chuyện: ') + name}
                            accessibilityState={{ selected: isActive }} onLongPress={agentQa ? undefined : options}
                            onPress={archived ? options : () => onSelect(item)} style={[styles.grow, styles.title]}>
                            <Text numberOfLines={2} style={[styles.body, isActive && styles.link]}>{name}</Text>
                            {isActive && <Text testID="chatbot-history-active-badge" style={styles.note}>Đang mở</Text>}
                          </Pressable>
                          {!agentQa && <Pressable accessibilityRole="button" accessibilityLabel={'Tùy chọn: ' + name} onPress={options} style={styles.icon}>
                            <AppIcon name="more" color={color.textSecondary} size={22} />
                          </Pressable>}
                        </View>;
                      })}
                    </View> : null)}
                    {hasMore && <Action testID="chatbot-history-load-more" icon="down" label={loadingMore ? 'Đang tải thêm...' : 'Tải thêm cuộc trò chuyện'}
                      disabled={loadingMore} onPress={onMore} />}
                  </>}
              </ScrollView>
            </> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
              {page !== 'rename' && <Text style={styles.selected}>{selected.title}</Text>}
              {page === 'rename' ? <>
                <TextInput autoFocus style={[styles.search, styles.input]} value={title} maxLength={180}
                  onChangeText={setTitle} accessibilityLabel="Tên cuộc trò chuyện" onSubmitEditing={rename} editable={!saving} />
                <Action icon="edit" label="Lưu tên" disabled={saving || !title.trim()} onPress={rename} />
              </> : page === 'delete' ? <>
                <Text style={styles.body}>Bạn sẽ không thể mở lại cuộc trò chuyện này. Giáo án đã lưu, lịch cá nhân và dữ liệu lưu vết vẫn được giữ.</Text>
                <Action label="Xóa khỏi lịch sử" danger icon="trash" disabled={saving || locked} onPress={() => void change('delete')} />
                <Action label="Hủy" icon="back" disabled={saving} onPress={back} />
              </> : <>
                <Action icon="edit" label="Đổi tên" disabled={saving} onPress={() => show('rename')} />
                {active && <Action icon="bookmark" label={selected.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'} disabled={saving}
                  onPress={() => void change({ pinned: !selected.pinned })} />}
                <Action icon="history" label={active ? 'Lưu trữ' : 'Khôi phục'} disabled={saving || locked}
                  onPress={() => void change({ archived: active })} />
                <Action icon="trash" danger label="Xóa khỏi lịch sử" disabled={saving || locked} onPress={() => show('delete')} />
                {locked && <Text style={styles.note}>Hãy hoàn tất lượt chat hoặc xử lý tin đang soạn trước khi lưu trữ hay xóa.</Text>}
              </>}
              {saving && <ActivityIndicator color={color.primary} />}
              {!!failure && <Text style={styles.danger} accessibilityRole="alert">{failure}</Text>}
            </ScrollView>}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </AnimatedView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(25, 19, 47, 0.28)' },
  panel: { flex: 1, backgroundColor: color.surface, paddingHorizontal: 14 },
  grow: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 8 },
  heading: { fontSize: 19, fontWeight: '700', color: color.textPrimary },
  content: { paddingVertical: 14, gap: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 13, backgroundColor: color.canvas,
    borderWidth: 1, borderColor: color.border, borderRadius: 16 },
  input: { minHeight: 46, fontSize: 16, paddingRight: 8, color: color.textPrimary },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 14 },
  title: { paddingVertical: 10, paddingLeft: 12, minHeight: 46, justifyContent: 'center', gap: 3 },
  action: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tint: { backgroundColor: color.brandSoft },
  dim: { opacity: 0.48 },
  body: { fontSize: 15, lineHeight: 22, color: color.textPrimary },
  selected: { paddingHorizontal: 12, marginBottom: 10, fontSize: 17, fontWeight: '600', color: color.textPrimary },
  link: { color: color.primary, fontSize: 15, fontWeight: '600' },
  note: { fontSize: 13, color: color.textSecondary },
  group: { paddingLeft: 12, marginTop: 10, marginBottom: 6, color: color.textSecondary, fontSize: 13, fontWeight: '600' },
  danger: { color: color.dangerPressed },
});
