import React, { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { aiKnowledgeApi, countCodePoints } from '@/services/aiKnowledgeApi';
import { createCommandKey } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import { AppIcon, AppIconName } from '@/design-system/components/AppIcon';
import { StudentBottomNav, STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { ChatbotSessionProvider, useChatbotSession } from '@/features/chatbot/ChatbotSession';
import { answerPresentation, chatbotError, questionIssue, safeSourceUrl } from '@/features/chatbot/chatbotPresentation';
import { useDiaryScope } from './useDiaryScope';
import { useStudentTabShell } from './StudentTabShellContext';

const suggestions = ['Nên phân bổ ngày tập và ngày nghỉ trong tuần như thế nào?', 'WHO khuyến nghị hoạt động thể chất hàng tuần cho người lớn ra sao?'];
function IconAction({ name, label, onPress, disabled, iconColor = palette.textPrimary, style, testID }: { name: AppIconName; label: string; onPress: () => void; disabled?: boolean; iconColor?: string; style?: object; testID?: string }) {
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[styles.icon, style, disabled && { opacity: 0.45 }]}><AppIcon name={name} color={iconColor} size={25} /></Pressable>;
}
export function StudentChatbotTabScreen() {
  const session = useChatbotSession();
  return session ? <ChatbotContent /> : <ChatbotSessionProvider><ChatbotContent /></ChatbotSessionProvider>;
}
function ChatbotContent() {
  const { state, setState } = useChatbotSession()!;
  const tabShell = useStudentTabShell();
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding(); const router = useRouter();
  const live = useDiaryScope([user?.id, activeCapability, state.conversation].join(':'));
  const operation = useRef(0); const operationConversation = useRef(state.conversation); const controller = useRef<AbortController | null>(null); const locked = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null); const draftInput = useRef<ComponentRef<typeof TextInput>>(null); const nearBottom = useRef(true);
  const [newMessages, setNewMessages] = useState(false); const [inputHeight, setInputHeight] = useState(44);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [menu, setMenu] = useState(false); const [confirm, setConfirm] = useState<'NEW' | 'RETRY' | null>(null);
  const [retryQuestion, setRetryQuestion] = useState(''); const [notice, setNotice] = useState('');
  const [retryAt, setRetryAt] = useState(0); const [cooldown, setCooldown] = useState(false);
  const allowed = activeCapability === 'STUDENT' ? !!user?.capabilities?.hasStudentProfile : activeCapability === 'TRAINER' && !!user?.capabilities?.hasTrainerProfile;
  const waiting = state.turns.some(turn => turn.waiting);
  const stop = useCallback(() => {
    if (operationConversation.current !== state.conversation) return;
    operation.current++; controller.current?.abort(); controller.current = null; locked.current = false;
    setState(current => ({ ...current, turns: current.turns.map(turn => turn.waiting ? { ...turn, waiting: false, error: 'Đã dừng chờ. Máy chủ có thể vẫn đang xử lý; không tự gửi lại khi quay về.' } : turn) }));
  }, [setState, state.conversation]);
  useFocusEffect(useCallback(() => () => stop(), [stop]));
  const releaseSwipeLock = tabShell?.releaseSwipeLock;
  useFocusEffect(useCallback(() => () => releaseSwipeLock?.('chatbot-input'), [releaseSwipeLock]));
  useEffect(() => { if (!retryAt || retryAt <= Date.now()) return; const timer = setTimeout(() => setCooldown(false), retryAt - Date.now()); return () => clearTimeout(timer); }, [retryAt]);
  useEffect(() => {
    if (typeof Keyboard?.addListener !== 'function') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const s2 = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => { s1?.remove?.(); s2?.remove?.(); };
  }, []);
  const modalOpen = menu || !!confirm;
  useEffect(() => {
    if (!tabShell) return;
    if (modalOpen) tabShell.acquireSwipeLock('chatbot-modal');
    else tabShell.releaseSwipeLock('chatbot-modal');
    return () => tabShell.releaseSwipeLock('chatbot-modal');
  }, [tabShell, modalOpen]);
  const ask = async (question: string) => {
    if (!allowed || !live() || locked.current || cooldown) return;
    const issue = questionIssue(question); if (issue) { setNotice(issue); return; }
    operationConversation.current = state.conversation;
    locked.current = true; const generation = ++operation.current; const abort = new AbortController(); controller.current = abort;
    const id = createCommandKey(); const text = question.trim();
    const current = () => live() && generation === operation.current && !abort.signal.aborted;
    const scope = { ...binding, shouldContinue: current };
    setNotice(''); setConfirm(null);
    setState(previous => ({ ...previous, draft: text, turns: [...previous.turns, { id, question: text, waiting: true }] }));
    try {
      const response = await aiKnowledgeApi.queryKnowledge({ question: text, language: 'vi', includePersonalContext: false, correlationId: id }, { signal: abort.signal, scope, retryOn401: false });
      if (!current()) return;
      const failed = response.runStatus !== 'SUCCEEDED' && response.resultType !== 'BLOCKED';
      setState(previous => ({ ...previous, draft: failed ? previous.draft : '', turns: previous.turns.map(turn => turn.id === id ? { ...turn, response, error: failed ? 'Lượt tra cứu chưa hoàn tất hợp lệ. Kết quả chưa được xác nhận; bạn có thể tra cứu lại bằng lượt mới.' : undefined, waiting: false } : turn) }));
    } catch (error) {
      if (!current()) return;
      setState(previous => ({ ...previous, turns: previous.turns.map(turn => turn.id === id ? { ...turn, waiting: false, error: chatbotError(error) } : turn) }));
      if (error instanceof ApiError && error.status === 429) { const until = Date.now() + (error.retryAfterSeconds ?? 30) * 1000; setRetryAt(until); setCooldown(true); }
    } finally { if (generation === operation.current) { locked.current = false; controller.current = null; } }
  };
  const submit = () => {
    if (!live() || locked.current || waiting || cooldown) return;
    const question = state.draft.trim(); const issue = questionIssue(question); if (issue) { setNotice(issue); return; }
    const previous = state.turns[state.turns.length - 1];
    if (previous?.error && previous.question === question) { setRetryQuestion(question); setConfirm('RETRY'); return; }
    void ask(question);
  };
  const newConversation = () => { if (!live()) return; if (state.turns.length || state.draft.trim()) setConfirm('NEW'); else { setMenu(false); setNotice('Đã sẵn sàng cho câu hỏi mới.'); } };
  const reset = () => { stop(); nearBottom.current = true; setNewMessages(false); setState(previous => ({ conversation: previous.conversation + 1, draft: '', turns: [] })); setMenu(false); setConfirm(null); setNotice(''); };
  const go = (route: string) => { stop(); setMenu(false); router.push(route as never); };
  if (!allowed) return null;
  return <SafeAreaView edges={['top']} style={styles.screen}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <View testID="student-chatbot-tab-screen" style={[styles.page, { paddingBottom: keyboardVisible ? spacing.sm : STUDENT_BOTTOM_NAV_CLEARANCE }]}>
        <View style={styles.header}><IconAction name="menu" label="Mở menu chatbot" onPress={() => setMenu(true)} /><Text accessibilityRole="header" style={styles.brand}>Chatbot</Text><IconAction name="compose" label="Cuộc trò chuyện mới" onPress={newConversation} /></View>
        <ScrollView ref={scroll} testID="chatbot-messages" style={{ flex: 1, minHeight: 0 }} contentContainerStyle={styles.messages} keyboardShouldPersistTaps="handled" scrollEventThrottle={100}
          onScroll={event => { const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent; nearBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80; if (nearBottom.current) setNewMessages(false); }}
          onContentSizeChange={() => { if (nearBottom.current) scroll.current?.scrollToEnd({ animated: false }); else setNewMessages(true); }}>
          {!state.turns.length ? <Text style={styles.note}>Hỏi kiến thức thể hình. Mỗi câu hỏi được xử lý riêng; các tin trước và dữ liệu cá nhân không tự được gửi kèm.</Text> : null}
          {state.turns.map(turn => <View key={turn.id} style={{ gap: 18 }}>
            <View style={styles.userMessage}><Text selectable style={styles.message}>{turn.question}</Text></View>
            {turn.waiting ? <View style={styles.assistant}><ActivityIndicator color={palette.primary} /><Text accessibilityLiveRegion="polite" style={styles.note}>Đang chờ kết quả...</Text></View> : turn.error ? <View style={styles.assistant}><Text accessibilityRole="alert" style={styles.message}>{turn.error}</Text><Pressable accessibilityRole="button" accessibilityLabel="Xem lựa chọn tra cứu lại" onPress={() => { if (!live() || locked.current) return; setRetryQuestion(turn.question); setConfirm('RETRY'); }} style={styles.textAction}><Text style={styles.link}>Tra cứu lại bằng lượt mới</Text></Pressable></View> : turn.response ? (() => {
              const result = turn.response; const presentation = answerPresentation(result);
              return <View style={styles.assistant}><Text style={styles.note}>{presentation.provenance}</Text><Text style={styles.label}>{presentation.title}</Text><Text selectable accessibilityLiveRegion="polite" style={styles.message}>{presentation.body}</Text>
                {(result.limitations ?? []).map((item, index) => <Text key={'limit-' + index} style={styles.note}>Giới hạn: {item}</Text>)}
                {(result.missingData ?? []).map((item, index) => <Text key={'missing-' + index} style={styles.note}>Còn thiếu: {item}</Text>)}
                {(presentation.information ? result.citations ?? [] : []).map((citation, index) => { const url = safeSourceUrl(citation.locator?.sourcePath); return <View key={index} style={styles.source}><Text style={styles.label}>Nguồn {index + 1}{citation.locator?.heading ? ' · ' + citation.locator.heading : ''}</Text>{citation.quoteOrExcerpt ? <Text selectable style={styles.note}>{citation.quoteOrExcerpt}</Text> : null}{url ? <Pressable accessibilityRole="link" accessibilityLabel={'Mở nguồn tham khảo ' + (index + 1)} onPress={() => { void Linking.openURL(url).catch(() => { if (live()) setNotice('Chưa mở được nguồn tham khảo.'); }); }} style={styles.textAction}><Text style={styles.link}>Mở nguồn tham khảo</Text></Pressable> : null}</View>; })}
              </View>;
            })() : null}
          </View>)}
        </ScrollView>
        {newMessages ? <Pressable accessibilityRole="button" accessibilityLabel="Đi tới tin mới" style={styles.textAction} onPress={() => { nearBottom.current = true; scroll.current?.scrollToEnd({ animated: true }); setNewMessages(false); }}><Text style={styles.link}>Tin mới ↓</Text></Pressable> : null}
        {!state.turns.length ? <View style={styles.suggestions}>{suggestions.map((question, index) => <Pressable key={question} testID={'chatbot-suggestion-' + index} accessibilityRole="button" accessibilityLabel={'Điền câu hỏi: ' + question} onPress={() => { if (live() && !locked.current) { setState(previous => ({ ...previous, draft: question })); setNotice(''); draftInput.current?.focus?.(); } }} style={styles.suggestion}><AppIcon name={index ? 'knowledge' : 'calendar'} color={palette.primary} size={22} /><Text style={[styles.message, { ...typography.bodySmall, flex: 1, color: palette.textPrimary }]}>{question}</Text></Pressable>)}</View> : null}
        {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
        {cooldown ? <Text style={styles.note}>Đang chờ giới hạn gửi được mở lại.</Text> : null}
        <View style={styles.composer}>
          <IconAction name="plus" label={activeCapability === 'STUDENT' ? 'Mở hội thoại AI và gửi ảnh' : 'Khả năng đính kèm tệp'} iconColor={palette.textSecondary} style={styles.tool} onPress={() => activeCapability === 'STUDENT' ? go('/ai-knowledge/conversation') : setNotice('Hỏi đáp này chưa hỗ trợ đọc tệp đính kèm. Chưa chọn hoặc tải tệp nào.')} />
          <TextInput ref={draftInput} testID="chatbot-draft" accessibilityLabel="Tin nhắn cho Chatbot" placeholder="Hỏi Chatbot" placeholderTextColor={palette.textSecondary} value={state.draft} editable={!waiting} multiline maxLength={2000}
            onFocus={() => tabShell?.acquireSwipeLock('chatbot-input')} onBlur={() => tabShell?.releaseSwipeLock('chatbot-input')}
            onChangeText={draft => { if (live() && !locked.current) setState(previous => ({ ...previous, draft })); }}
            onContentSizeChange={event => setInputHeight(Math.max(44, Math.min(120, event.nativeEvent.contentSize.height)))}
            onKeyPress={event => { const key = event.nativeEvent as typeof event.nativeEvent & { shiftKey?: boolean; isComposing?: boolean }; if (Platform.OS === 'web' && key.key === 'Enter' && !key.shiftKey && !key.isComposing) { event.preventDefault(); submit(); } }}
            style={[styles.input, { height: state.draft ? inputHeight : 44 }]} />
          <IconAction name="microphone" label="Khả năng nhập bằng giọng nói" iconColor={palette.textSecondary} style={styles.tool} onPress={() => setNotice('Nhập giọng nói chưa được hỗ trợ. Hãy nhập câu hỏi bằng chữ.')} />
          {waiting ? <IconAction testID="chatbot-stop" name="close" label="Dừng chờ kết quả" iconColor={palette.textOnPrimary} style={[styles.send, { backgroundColor: palette.primary }]} onPress={stop} /> : <IconAction testID="chatbot-send" name={state.draft.trim() ? 'send' : 'voice'} label={state.draft.trim() ? 'Gửi câu hỏi' : 'Khả năng trò chuyện giọng nói'} disabled={cooldown} iconColor={state.draft.trim() ? palette.textOnPrimary : palette.primary} style={[styles.send, state.draft.trim() ? { backgroundColor: palette.primary } : { backgroundColor: palette.brandSoft }]} onPress={() => state.draft.trim() ? submit() : setNotice('Trò chuyện giọng nói chưa được hỗ trợ. Hãy nhập câu hỏi bằng chữ.')} />}
        </View>
        <Text style={styles.smallNote}>{countCodePoints(state.draft.trim())}/1.000 · Lưu tạm trong phiên · Không tự thay đổi kế hoạch</Text>
      </View>
    </KeyboardAvoidingView>
    {!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="chatbot" variant="light" /> : null}
    <Modal visible={menu || !!confirm} transparent animationType="fade" onRequestClose={() => { setMenu(false); setConfirm(null); }}>
      <View style={styles.backdrop}><View accessibilityViewIsModal style={styles.dialog}>
        <View style={styles.header}><Text accessibilityRole="header" style={styles.label}>{confirm === 'NEW' ? 'Cuộc trò chuyện mới?' : confirm === 'RETRY' ? 'Tra cứu lại bằng lượt mới?' : 'Chatbot'}</Text><IconAction name="close" label="Đóng menu hoặc xác nhận chatbot" onPress={() => { setMenu(false); setConfirm(null); }} /></View>
        <ScrollView contentContainerStyle={{ gap: 14 }}>
          {confirm ? <><Text style={styles.message}>{confirm === 'NEW' ? 'Xóa bản nháp và các tin đang hiển thị trong phiên này? Các lượt tra cứu AI trên máy chủ vẫn được giữ. Lượt đang chờ có thể tiếp tục xử lý.' : 'Kết quả lượt trước có thể chưa rõ. Tra cứu lại tạo lượt xử lý mới, có thể phát sinh thêm chi phí theo dịch vụ đang dùng; không có cơ chế chống tạo lượt trùng cho hỏi đáp.'}</Text><Pressable testID="chatbot-confirm" accessibilityRole="button" accessibilityLabel={confirm === 'NEW' ? 'Xác nhận cuộc trò chuyện mới' : 'Xác nhận tạo lượt tra cứu mới'} disabled={confirm === 'RETRY' && (waiting || cooldown)} onPress={() => { if (!live()) return; if (confirm === 'NEW') reset(); else void ask(retryQuestion); }} style={styles.menuAction}><Text style={styles.label}>{confirm === 'NEW' ? 'Tạo cuộc trò chuyện mới' : 'Tạo lượt tra cứu mới'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Giữ nguyên hội thoại" onPress={() => setConfirm(null)} style={styles.menuAction}><Text style={styles.message}>Giữ nguyên</Text></Pressable></> : <>
            <Pressable accessibilityRole="button" accessibilityLabel="Tạo cuộc trò chuyện mới từ menu" onPress={newConversation} style={styles.menuAction}><Text style={styles.label}>＋ Cuộc trò chuyện mới</Text></Pressable>
            <Text style={styles.note}>Lịch sử đang hiển thị chỉ nằm trong phiên đăng nhập này. Từng câu hỏi được xử lý độc lập; chưa có lịch sử hội thoại nhiều lượt từ máy chủ.</Text>
            {[['Mở hội thoại AI và nhận diện ảnh','/ai-knowledge/conversation'],['Mở hỏi đáp kiến thức AI','/ai-knowledge'],['Xem tóm tắt tiến độ AI','/progress-summary'],['Mở phân tích món ăn bằng văn bản','/nutrition/food-analysis'],['Mở kế hoạch tập luyện','/workout-plans'],['Quay về trang chủ','/(app)']].filter(([, route]) => activeCapability === 'STUDENT' || ['/ai-knowledge', '/(app)'].includes(route)).map(([label, route]) => <Pressable key={route} testID={route === '/ai-knowledge' ? 'chatbot-open-ai-knowledge' : undefined} accessibilityRole="button" accessibilityLabel={label} onPress={() => go(route)} style={styles.menuAction}><Text style={styles.message}>{label}</Text></Pressable>)}
            <Text style={styles.note}>Học viên có thể gửi ảnh bài tập và xem lịch sử trong Hội thoại AI. Giọng nói và streaming chưa được hỗ trợ. Câu trả lời mô phỏng sẽ được gắn nhãn từ thông tin dịch vụ trả về.</Text>
          </>}
        </ScrollView>
      </View></View>
    </Modal>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas }, page: { flex: 1, width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 12, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }, brand: { ...typography.label, color: palette.textPrimary, fontSize: 16 },
  icon: { width: 46, height: 46, borderRadius: 23, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' }, tool: { backgroundColor: 'transparent', borderWidth: 0, width: 44, height: 44 }, send: { backgroundColor: palette.primary, borderWidth: 0, width: 44, height: 44 },
  messages: { paddingHorizontal: 4, paddingVertical: 18, gap: 22 }, message: { fontFamily: fontFamily.regular, fontWeight: '400', fontSize: 16, lineHeight: 26, color: palette.textPrimary }, label: { ...typography.label, color: palette.textPrimary }, note: { ...typography.caption, color: palette.textSecondary, lineHeight: 19 },
  userMessage: { alignSelf: 'flex-end', maxWidth: '87%', borderRadius: 22, backgroundColor: palette.brandSoft, borderWidth: 1, borderColor: palette.border, paddingVertical: 10, paddingHorizontal: 16 }, assistant: { alignSelf: 'flex-start', width: '95%', gap: 10 }, source: { padding: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 12, gap: 8 },
  suggestions: { gap: 10, paddingBottom: 16 }, suggestion: { minHeight: 44, flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }, composer: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 32, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.borderStrong, paddingVertical: 6, paddingHorizontal: 4 }, input: { flex: 1, minWidth: 0, fontFamily: fontFamily.regular, fontWeight: '400', color: palette.textPrimary, fontSize: 17, lineHeight: 24, paddingVertical: 9 },
  smallNote: { fontFamily: fontFamily.regular, fontWeight: '400', fontSize: 11, color: palette.textSecondary, textAlign: 'center', paddingTop: 10 }, notice: { ...typography.bodySmall, color: palette.warningText, paddingVertical: 8 }, textAction: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 }, link: { ...typography.bodySmall, color: palette.primary }, backdrop: { flex: 1, backgroundColor: 'rgba(37, 32, 56, 0.5)', justifyContent: 'center', alignItems: 'center', padding: 18 }, dialog: { width: '100%', maxWidth: 380, maxHeight: '88%', borderRadius: 22, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 20 }, menuAction: { minHeight: 48, backgroundColor: palette.surfaceSubtle, borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 13 },
});
