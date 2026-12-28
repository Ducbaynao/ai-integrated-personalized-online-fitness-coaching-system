import React from 'react';
import renderer from 'react-test-renderer';
import { ChatHistoryDrawer } from '@/features/chatbot/ChatHistoryDrawer';
import { request } from '@/services/apiClient';
import type { AiConversationSummary } from '@/types/aiAgent';

jest.mock('@/services/apiClient', () => ({
  request: jest.fn(),
  getAuthSessionBinding: () => ({ authEpoch: 2, capabilityEpoch: 5 }),
}));

const item: AiConversationSummary = {
  conversationId: 'history-id', actorRole: 'STUDENT', subjectId: 's', title: 'Thực đơn',
  status: 'ACTIVE', updatedAt: '2026-11-12T10:00:00Z',
};
const old: AiConversationSummary = { ...item, conversationId: 'old', title: 'Nghỉ ngơi', status: 'ARCHIVED' };

describe('ChatHistoryDrawer', () => {
  let tree: renderer.ReactTestRenderer;
  const props = {
    visible: true, items: [item, old], activeId: item.conversationId,
    busy: false, loading: false, loadingMore: false, hasMore: false, error: null,
    onNew: jest.fn(), onSelect: jest.fn(), onClose: jest.fn(), onRetry: jest.fn(),
    onMore: jest.fn(), onUpdated: jest.fn(), onRemoved: jest.fn(),
  };
  const find = (accessibilityLabel: string) => tree.root.findByProps({ accessibilityLabel });
  const tap = async (label: string) => {
    await renderer.act(async () => { find(label).props.onPress(); });
  };
  beforeEach(() => {
    jest.clearAllMocks();
    renderer.act(() => { tree = renderer.create(<ChatHistoryDrawer {...props} />); });
  });
  afterEach(() => renderer.act(() => tree.unmount()));

  it('matches Vietnamese titles with or without accents and selects the original conversation', async () => {
    renderer.act(() => find('Tìm theo tên').props.onChangeText('THUC DON'));
    await tap('Mở cuộc trò chuyện: Thực đơn');
    expect(props.onSelect).toHaveBeenCalledWith(item);
    renderer.act(() => find('Tìm theo tên').props.onChangeText('Không khớp'));
    expect(tree.root.findAllByProps({ testID: 'chatbot-history-item-history-id' })).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });

  it('persists scoped edits and pinning', async () => {
    const renamed = { ...item, title: 'Tháng 12' };
    (request as jest.Mock).mockResolvedValueOnce(renamed).mockResolvedValueOnce({ ...item, pinned: true });
    await tap('Tùy chọn: Thực đơn');
    await tap('Đổi tên');
    renderer.act(() => find('Tên cuộc trò chuyện').props.onChangeText(' Tháng 12 '));
    await tap('Lưu tên');
    expect(request).toHaveBeenCalledWith('/ai/conversations/history-id', expect.objectContaining({
      method: 'PATCH', body: { title: 'Tháng 12' }, expectedAuthEpoch: 2, expectedCapabilityEpoch: 5, retryOn401: false,
    }));
    expect(props.onUpdated).toHaveBeenCalledWith(renamed);
    await tap('Tùy chọn: Thực đơn');
    await tap('Ghim lên đầu');
    expect(props.onUpdated).toHaveBeenCalledWith({ ...item, pinned: true });
  });

  it('archives the active chat and starts a clean chat only after confirmation from the API', async () => {
    (request as jest.Mock).mockResolvedValueOnce({ ...item, status: 'ARCHIVED' });
    await tap('Tùy chọn: Thực đơn');
    await tap('Lưu trữ');
    expect(request).toHaveBeenCalledWith('/ai/conversations/history-id', expect.objectContaining({ body: { archived: true } }));
    expect(props.onUpdated).toHaveBeenCalledWith({ ...item, status: 'ARCHIVED' });
    expect(props.onNew).toHaveBeenCalledTimes(1);
  });

  it('keeps archived items separate and supports restoration', async () => {
    expect(tree.root.findAllByProps({ testID: 'chatbot-history-item-old' })).toHaveLength(0);
    (request as jest.Mock).mockResolvedValueOnce({ ...old, status: 'ACTIVE' });
    await tap('Đã lưu trữ');
    await tap('Tùy chọn: Nghỉ ngơi');
    await tap('Khôi phục');
    expect(request).toHaveBeenCalledWith('/ai/conversations/old', expect.objectContaining({ body: { archived: false } }));
    expect(props.onUpdated).toHaveBeenCalledWith({ ...old, status: 'ACTIVE' });
  });

  it('confirms removal, protects drafts, and only removes after a successful request', async () => {
    renderer.act(() => tree.update(<ChatHistoryDrawer {...props} hasDraft />));
    await tap('Tùy chọn: Thực đơn');
    expect(find('Xóa khỏi lịch sử').props.disabled).toBeTruthy();
    renderer.act(() => tree.update(<ChatHistoryDrawer {...props} />));
    await tap('Xóa khỏi lịch sử');
    expect(request).not.toHaveBeenCalled();
    (request as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    await tap('Xóa khỏi lịch sử');
    expect(props.onRemoved).not.toHaveBeenCalled();
    await tap('Xóa khỏi lịch sử');
    expect(props.onRemoved).toHaveBeenCalledWith('history-id');
  });
});
