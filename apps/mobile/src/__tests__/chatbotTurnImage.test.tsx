import React from 'react';
import renderer from 'react-test-renderer';
import { Image } from 'react-native';
import { ChatbotTurnImage } from '@/features/chatbot/ChatbotTurnImage';
import { aiAgentApi } from '@/services/aiAgentApi';

jest.mock('@/services/aiAgentApi', () => ({
  aiAgentApi: {
    downloadExerciseImageBytes: jest.fn(),
  },
  detectAllowedImageMagicMime: jest.fn(() => 'image/png'),
}));

jest.mock('@/features/chat/chatMediaFiles', () => ({
  localCopy: jest.fn((_bytes: Uint8Array, _mime: string, id: string) => `file:///cache/${id}.png`),
  releaseLocal: jest.fn(),
}));

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('ChatbotTurnImage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('displays localUri immediately and opens lightbox on press', async () => {
    const onPressImage = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          localUri="file:///tmp/camera-photo.jpg"
          authScopeKey="user-1:1:1"
          onPressImage={onPressImage}
        />,
      );
      await flush();
    });

    expect(aiAgentApi.downloadExerciseImageBytes).not.toHaveBeenCalled();
    const button = tree.root.findByProps({ accessibilityLabel: 'Xem ảnh bài tập kích thước lớn' });
    await renderer.act(async () => {
      button.props.onPress();
    });
    expect(onPressImage).toHaveBeenCalledWith('file:///tmp/camera-photo.jpg');
    await renderer.act(async () => {
      tree.unmount();
    });
  });

  it('loads authenticated bytes from mediaId when reopening history', async () => {
    (aiAgentApi.downloadExerciseImageBytes as jest.Mock).mockResolvedValueOnce(PNG_BYTES);
    const onPressImage = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          mediaId="media-123"
          authScopeKey="user-1:1:1"
          onPressImage={onPressImage}
        />,
      );
      await flush();
    });

    expect(aiAgentApi.downloadExerciseImageBytes).toHaveBeenCalledWith(
      'media-123',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const button = tree.root.findByProps({ accessibilityLabel: 'Xem ảnh bài tập kích thước lớn' });
    await renderer.act(async () => {
      button.props.onPress();
    });
    expect(onPressImage).toHaveBeenCalledWith('file:///cache/ai-media-123-0.png');
    await renderer.act(async () => {
      tree.unmount();
    });
  });

  it('falls back to mediaId authenticated download when localUri fails', async () => {
    (aiAgentApi.downloadExerciseImageBytes as jest.Mock).mockResolvedValueOnce(PNG_BYTES);
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          mediaId="media-fallback"
          localUri="file:///tmp/cleaned-up.jpg"
          authScopeKey="user-1:1:1"
          onPressImage={jest.fn()}
        />,
      );
      await flush();
    });

    const img = tree.root.findByType(Image);
    await renderer.act(async () => {
      img.props.onError();
      await flush();
    });

    expect(aiAgentApi.downloadExerciseImageBytes).toHaveBeenCalledWith(
      'media-fallback',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(tree.root.findByType(Image).props.source.uri).toBe('file:///cache/ai-media-fallback-0.png');
    await renderer.act(async () => {
      tree.unmount();
    });
  });

  it('shows error state and retries authenticated download when retry is pressed', async () => {
    (aiAgentApi.downloadExerciseImageBytes as jest.Mock)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(PNG_BYTES);

    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          mediaId="media-err"
          authScopeKey="user-1:1:1"
          onPressImage={jest.fn()}
        />,
      );
      await flush();
    });

    expect(tree.root.findByProps({ testID: 'chatbot-turn-image-error' })).toBeTruthy();
    const retryBtn = tree.root.findByProps({ accessibilityLabel: 'Thử tải lại ảnh' });
    await renderer.act(async () => {
      retryBtn.props.onPress();
      await flush();
    });

    expect(aiAgentApi.downloadExerciseImageBytes).toHaveBeenCalledTimes(2);
    expect(tree.root.findByProps({ accessibilityLabel: 'Xem ảnh bài tập kích thước lớn' })).toBeTruthy();
    await renderer.act(async () => {
      tree.unmount();
    });
  });

  it('reloads image when authScopeKey changes (account switch)', async () => {
    (aiAgentApi.downloadExerciseImageBytes as jest.Mock).mockResolvedValue(PNG_BYTES);

    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          mediaId="media-1"
          authScopeKey="user-1:1:1"
          onPressImage={jest.fn()}
        />,
      );
      await flush();
    });
    expect(aiAgentApi.downloadExerciseImageBytes).toHaveBeenCalledTimes(1);

    await renderer.act(async () => {
      tree.update(
        <ChatbotTurnImage
          mediaId="media-1"
          authScopeKey="user-2:2:1"
          onPressImage={jest.fn()}
        />,
      );
      await flush();
    });
    expect(aiAgentApi.downloadExerciseImageBytes).toHaveBeenCalledTimes(2);
    await renderer.act(async () => {
      tree.unmount();
    });
  });
});
