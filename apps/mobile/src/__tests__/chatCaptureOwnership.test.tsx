import React, { useState } from 'react';
import renderer from 'react-test-renderer';
import { ChatCaptureModal } from '@/features/chat/ChatCapture';
import { releaseLocal } from '@/features/chat/chatMediaFiles';
import type { MediaDraft } from '@/services/chatContentApi';

const mockTakePictureAsync = jest.fn();

jest.mock('expo-camera', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()],
    CameraView: React.forwardRef(function MockCameraView(
      props: { onCameraReady?: () => void },
      ref: React.Ref<{ takePictureAsync: typeof mockTakePictureAsync }>,
    ) {
      React.useImperativeHandle(ref, () => ({
        takePictureAsync: mockTakePictureAsync,
      }));
      React.useEffect(() => {
        props.onCameraReady?.();
      }, [props]);
      return React.createElement(View, { testID: 'mock-camera-view' });
    }),
  };
});

jest.mock('@/features/chat/chatMediaFiles', () => ({
  releaseLocal: jest.fn(),
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('ChatCaptureModal ownership and temp file cleanup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTakePictureAsync.mockResolvedValue({
      uri: 'file:///cache/Camera/cam-1.jpg',
      width: 1080,
      height: 1440,
    });
  });

  it('shows captured photo in preview and does not delete file when onSend closes modal', async () => {
    const receivedDrafts: MediaDraft[] = [];

    function Harness() {
      const [visible, setVisible] = useState(true);
      return (
        <ChatCaptureModal
          visible={visible}
          sending={false}
          error=""
          onClose={() => setVisible(false)}
          onResetError={() => undefined}
          onSend={async (draft) => {
            receivedDrafts.push(draft);
            setVisible(false);
            return true;
          }}
        />
      );
    }

    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(<Harness />);
      await flush();
    });

    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'capture-shutter' }).props.onPress();
      await flush();
    });

    const previewImg = tree.root.findByProps({ testID: 'capture-preview-image' });
    expect(previewImg.props.source).toEqual({ uri: 'file:///cache/Camera/cam-1.jpg' });

    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'capture-preview-send' }).props.onPress();
      await flush();
    });

    expect(receivedDrafts).toHaveLength(1);
    expect(receivedDrafts[0].uri).toBe('file:///cache/Camera/cam-1.jpg');
    expect(releaseLocal).not.toHaveBeenCalled();

    await renderer.act(async () => {
      tree.unmount();
    });
    expect(releaseLocal).not.toHaveBeenCalled();
  });

  it('cleans up temp file when user backs out from preview without sending', async () => {
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatCaptureModal
          visible
          sending={false}
          error=""
          onClose={jest.fn()}
          onResetError={jest.fn()}
          onSend={jest.fn(async () => true)}
        />,
      );
      await flush();
    });

    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'capture-shutter' }).props.onPress();
      await flush();
    });

    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'capture-preview-back' }).props.onPress();
      await flush();
    });

    expect(releaseLocal).toHaveBeenCalledWith('file:///cache/Camera/cam-1.jpg');
    await renderer.act(async () => {
      tree.unmount();
    });
  });
});
