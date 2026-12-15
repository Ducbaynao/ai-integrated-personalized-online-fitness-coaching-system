import React, { useState } from "react";
import renderer, { act } from "react-test-renderer";
import { BackHandler, Image, Keyboard, Modal } from "react-native";
import * as Picker from "expo-image-picker";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as MediaLibrary from "expo-media-library/legacy";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CoachChatModal } from "@/features/daily-diary/coach/CoachChatModal";
import { chatApi } from "@/services/chatApi";
import { createChatDraftStore } from "@/features/chat/ChatScreens";
import type { CoachingRelationship } from "@/types/coaching";
import { ChatbotSessionProvider } from "@/features/chatbot/ChatbotSession";
import { releaseLocal } from "@/features/chat/chatMediaFiles";
import { ChatContentComposer } from "@/features/chat/ChatContentComposer";
import { ChatTextEntry } from "@/features/chat/ChatTextEntry";
import { AppIcon } from "@/design-system/components/AppIcon";
import { contentApi } from "@/services/chatContentApi";

let mockNativeExpoGo = false;
jest.mock('expo', () => ({ ...jest.requireActual('expo'), isRunningInExpoGo: () => mockNativeExpoGo }));
const mockCameraTakePicture = jest.fn();
jest.mock("expo-constants", () => {
  const actual = jest.requireActual("expo-constants");
  return { ...actual, __esModule: true, default: { ...actual.default, executionEnvironment: "bare" } };
});
let mockCameraPerm = { granted: true, canAskAgain: true };
const mockRequestCameraPerm = jest.fn(async () => mockCameraPerm);

let mockGate: "checking" | "offline" | "denied" | null = null;
jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ privateGate: mockGate, activeCapability: "STUDENT", user: { id: "s", timezone: "Asia/Ho_Chi_Minh" } }),
}));
jest.mock("@/features/chat/useChatUpdates", () => ({ useChatUpdates: () => [] }));
jest.mock("@/services/chatApi", () => ({ chatApi: {
  openCurrent: jest.fn(), conversations: jest.fn(), conversation: jest.fn(), messages: jest.fn(),
} }));
jest.mock("@/services/coachingApi", () => ({
  ...jest.requireActual("@/services/coachingApi"),
  coachingApi: { getRelationships: async () => ({ items: [], hasMore: false }) },
}));
jest.mock("expo-camera", () => {
  const React = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  const MockCameraView = React.forwardRef(function MockCameraView(props: any, ref: any) {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: mockCameraTakePicture,
    }));
    return <View {...props} />;
  });
  return {
    useCameraPermissions: () => [mockCameraPerm, mockRequestCameraPerm],
    CameraView: MockCameraView,
  };
});
jest.mock("expo-media-library/legacy", () => ({
  MediaType: { photo: "photo" },
  SortBy: { creationTime: "creationTime" },
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getAssetsAsync: jest.fn(),
  getAssetInfoAsync: jest.fn(),
  presentPermissionsPickerAsync: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("expo-file-system", () => ({
  FileMode: { ReadOnly: "r" },
  File: jest.fn().mockImplementation((uri: string) => ({
    exists: true,
    size: 1024,
    open: () => ({
      readBytes: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
      close: jest.fn(),
    }),
    bytes: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    uri,
  })),
}));
jest.mock("@/services/chatContentApi", () => ({
  ...jest.requireActual("@/services/chatContentApi"),
  contentApi: { media: jest.fn() },
}));
jest.mock("@/features/chat/chatMediaFiles", () => ({
  releaseLocal: jest.fn(),
  stopPlayback: jest.fn(),
}));

const send = contentApi.media as jest.Mock;
const getPerm = MediaLibrary.getPermissionsAsync as jest.Mock;
const reqPerm = MediaLibrary.requestPermissionsAsync as jest.Mock;
const getAssets = MediaLibrary.getAssetsAsync as jest.Mock;
const getAssetInfo = MediaLibrary.getAssetInfoAsync as jest.Mock;
const presentLimited = MediaLibrary.presentPermissionsPickerAsync as jest.Mock;
const systemPicker = Picker.launchImageLibraryAsync as jest.Mock;

let tree: renderer.ReactTestRenderer;
let current = true;

function ComposerHarness(extraProps: Record<string, unknown> = {}) {
  const [text, setText] = useState("Tin đang soạn");
  return (
    <ChatContentComposer
      recipient="Bạn tập"
      target={{ channel: "SOCIAL", thread: "qa", live: () => current }}
      refresh={jest.fn()}
      onInsertEmoji={(emoji) => setText((prev) => prev + emoji)}
      entry={
        <ChatTextEntry
          inputTestID="composer-text-input"
          value={text}
          onChange={setText}
          onSend={jest.fn()}
          onEmoji={() => undefined}
          locked={false}
          busy={false}
        />
      }
      {...extraProps}
    />
  );
}

function mount(extraProps: Record<string, unknown> = {}) {
  act(() => {
    tree = renderer.create(<ComposerHarness {...extraProps} />);
  });
}

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
};

const byTestID = (testID: string) =>
  tree.root.findAll((n) => n.props?.testID === testID)[0];

const pressableByTestID = (testID: string) =>
  tree.root.findAll(
    (n) => n.props?.testID === testID && typeof n.props?.onPress === "function",
  )[0];

const pressableByLabel = (label: string) =>
  tree.root.findAll(
    (n) => n.props?.accessibilityLabel === label && typeof n.props?.onPress === "function",
  )[0];

const allByTestID = (testID: string) =>
  tree.root.findAll((n) => n.props?.testID === testID && typeof n.type !== "function");

async function pressTestID(testID: string) {
  await act(async () => {
    await pressableByTestID(testID).props.onPress();
  });
  await flush();
}

async function pressLabel(label: string) {
  await act(async () => {
    await pressableByLabel(label).props.onPress();
  });
  await flush();
}

beforeEach(() => {
  mockGate = null;
  jest.clearAllMocks();
  current = true;
  mockNativeExpoGo = false;
  Object.defineProperty(Constants, "executionEnvironment", { value: ExecutionEnvironment.Bare, configurable: true });
  mockCameraPerm = { granted: true, canAskAgain: true };
  getPerm.mockResolvedValue({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "all" });
  reqPerm.mockResolvedValue({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "all" });
  getAssets.mockResolvedValue({
    assets: [
      { id: "a1", uri: "file:///photos/1.png", filename: "1.png" },
      { id: "a2", uri: "file:///photos/2.png", filename: "2.png" },
    ],
    endCursor: "a2",
    hasNextPage: false,
  });
  getAssetInfo.mockImplementation(async (id: string) => ({
    id,
    localUri: `file:///photos/${id}.png`,
    filename: `${id}.png`,
  }));
});

afterEach(() => {
  act(() => tree?.unmount());
});

it("camera flow keeps full-screen preview with back and pill Send unchanged", async () => {
  mockCameraTakePicture.mockResolvedValue({ uri: "file:///cache/cam-1.jpg" });
  send.mockResolvedValue({ messageId: "m-cam" });

  mount();
  await pressTestID("chat-camera-button");

  expect(byTestID("chat-capture-modal")).toBeTruthy();
  expect(byTestID("chat-capture-camera")).toBeTruthy();

  act(() => { byTestID("chat-capture-camera").props.onCameraReady(); });
  await pressTestID("capture-shutter");

  expect(byTestID("capture-preview-screen")).toBeTruthy();
  expect(byTestID("capture-preview-back")).toBeTruthy();
  expect(byTestID("capture-preview-send")).toBeTruthy();
  const json = JSON.stringify(tree.toJSON());
  for (const forbidden of ["HD", "Sticker", "Tải xuống", "Chỉnh sửa", "Văn bản"]) {
    expect(json).not.toContain(forbidden);
  }
  expect(send).not.toHaveBeenCalled();

  await pressTestID("capture-preview-back");
  expect(allByTestID("capture-preview-screen")).toHaveLength(0);
  expect(byTestID("chat-capture-camera")).toBeTruthy();
  expect(send).not.toHaveBeenCalled();

  act(() => { byTestID("chat-capture-camera").props.onCameraReady(); });
  await pressTestID("capture-shutter");
  await pressTestID("capture-preview-send");
  expect(send).toHaveBeenCalledTimes(1);
  expect(allByTestID("chat-capture-modal")).toHaveLength(0);
});

it("inline photo picker loads system library without X/caption, toggles on same button, and supports retry", async () => {
  const dismissSpy = jest.spyOn(Keyboard, "dismiss");
  mount();
  await pressTestID("chat-album-button");

  expect(dismissSpy).toHaveBeenCalled();
  expect(byTestID("inline-photo-picker")).toBeTruthy();
  expect(byTestID("media-library-grid")).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: "gymstar-sheet-backdrop" })).toHaveLength(0);
  expect(allByTestID("photo-picker-close")).toHaveLength(0);
  expect(allByTestID("photo-caption-input")).toHaveLength(0);
  expect(allByTestID("system-photo-picker-btn")).toHaveLength(0);

  await pressTestID("photo-grid-item-a1");
  await pressTestID("photo-grid-item-a2");
  expect(byTestID("selected-photos-strip")).toBeTruthy();
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  expect(byTestID("remove-selected-photo-2")).toBeTruthy();

  // Closing and reopening via the same album button preserves selected photos & text draft
  await pressTestID("chat-album-button");
  expect(allByTestID("inline-photo-picker")).toHaveLength(0);
  expect(send).not.toHaveBeenCalled();
  expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn");

  await pressTestID("chat-album-button");
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  expect(byTestID("remove-selected-photo-2")).toBeTruthy();

  await pressTestID("remove-selected-photo-1");
  expect(allByTestID("remove-selected-photo-2")).toHaveLength(0);
  await pressTestID("photo-grid-item-a1");

  send
    .mockResolvedValueOnce({ messageId: "m1" })
    .mockRejectedValueOnce(new Error("Mất mạng"))
    .mockResolvedValueOnce({ messageId: "m2" });

  await pressTestID("photo-send-button");
  expect(send).toHaveBeenCalledTimes(2);
  const retryDraft = send.mock.calls[1][1];

  await pressTestID("photo-send-button");
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[2][1]).toBe(retryDraft);
  expect(allByTestID("inline-photo-picker")).toHaveLength(0);
  dismissSpy.mockRestore();
});

it("opens the system picker in Expo Go without requesting broad library permissions and preserves previews when toggled", async () => {
  Object.defineProperty(Constants, "executionEnvironment", { value: ExecutionEnvironment.StoreClient, configurable: true });
  expect(Constants.executionEnvironment).toBe(ExecutionEnvironment.StoreClient);
  systemPicker.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/system.png", fileName: "system.png", mimeType: "image/png" }] });
  mount();
  await pressTestID("chat-album-button");
  expect(systemPicker).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 5 }));
  expect(getPerm).not.toHaveBeenCalled();
  expect(reqPerm).not.toHaveBeenCalled();
  expect(getAssets).not.toHaveBeenCalled();
  expect(allByTestID("photo-permission-denied")).toHaveLength(0);
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
  await pressTestID("chat-album-button");
  await pressTestID("chat-album-button");
  expect(systemPicker).toHaveBeenCalledTimes(1);
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  systemPicker.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/second.png", fileName: "second.png", mimeType: "image/png" }] });
  await pressTestID("web-add-photo-tile");
  expect(systemPicker).toHaveBeenLastCalledWith(expect.objectContaining({ selectionLimit: 4 }));
  expect(byTestID("remove-selected-photo-2")).toBeTruthy();
  send.mockResolvedValue({ messageId: "photo-sent" });
  await pressTestID("photo-send-button");
  expect(send).toHaveBeenCalledTimes(2);
});

it("canceling the system picker in Expo Go preserves the text draft and does not report denied library access", async () => {
  Object.defineProperty(Constants, "executionEnvironment", { value: ExecutionEnvironment.StoreClient, configurable: true });
  systemPicker.mockResolvedValueOnce({ canceled: true, assets: null });
  mount();
  await pressTestID("chat-album-button");
  expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn");
  expect(allByTestID("photo-permission-denied")).toHaveLength(0);
  expect(reqPerm).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('uses the native Expo Go marker even when Constants reports bare and appOwnership is null', async () => {
  mockNativeExpoGo = true;
  Object.defineProperty(Constants, 'executionEnvironment', { value: ExecutionEnvironment.Bare, configurable: true });
  Object.defineProperty(Constants, 'appOwnership', { value: null, configurable: true });
  systemPicker.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///native.png', fileName: 'native.png', mimeType: 'image/png' }] });
  mount();
  await pressTestID('chat-album-button');
  expect(systemPicker).toHaveBeenCalledTimes(1);
  expect(getPerm).not.toHaveBeenCalled();
  expect(reqPerm).not.toHaveBeenCalled();
  expect(getAssets).not.toHaveBeenCalled();
  expect(allByTestID('photo-permission-denied')).toHaveLength(0);
  expect(byTestID('remove-selected-photo-1')).toBeTruthy();
});

it("opens library directly when granted, requests OS permission once when undetermined, and handles limited/denied without intermediate buttons", async () => {
  // Already granted ("all"): loads immediately without requesting permission again
  mount();
  await pressTestID("chat-album-button");
  expect(reqPerm).not.toHaveBeenCalled();
  expect(systemPicker).not.toHaveBeenCalled();
  expect(byTestID("media-library-grid")).toBeTruthy();
  await pressTestID("chat-album-button");

  // Undetermined -> requests OS permission once, then loads grid automatically
  getPerm.mockResolvedValueOnce({ granted: false, status: "undetermined", canAskAgain: true, accessPrivileges: "none" });
  reqPerm.mockResolvedValueOnce({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "all" });
  await pressTestID("chat-album-button");
  expect(reqPerm).toHaveBeenCalledTimes(1);
  expect(systemPicker).not.toHaveBeenCalled();
  expect(byTestID("media-library-grid")).toBeTruthy();
  await pressTestID("chat-album-button");

  // Limited permission: shows allowed photos + "Chọn thêm"
  getPerm.mockResolvedValueOnce({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "limited" });
  await pressTestID("chat-album-button");
  expect(byTestID("limited-photo-banner")).toBeTruthy();
  await pressTestID("limited-add-more-photos");
  expect(presentLimited).toHaveBeenCalledWith(["photo"]);
  await pressTestID("chat-album-button");

  // Denied permission: shows notice without intermediate "Cấp quyền ảnh" / "Chọn từ thư viện hệ thống" buttons
  getPerm.mockResolvedValueOnce({ granted: false, status: "denied", canAskAgain: true, accessPrivileges: "none" });
  reqPerm.mockResolvedValueOnce({ granted: false, status: "denied", canAskAgain: false, accessPrivileges: "none" });
  await pressTestID("chat-album-button");
  expect(byTestID("photo-permission-denied")).toBeTruthy();
  const deniedJson = JSON.stringify(tree.toJSON());
  expect(deniedJson).not.toContain("Cấp quyền ảnh");
  expect(deniedJson).not.toContain("Chọn từ thư viện hệ thống");
  expect(systemPicker).not.toHaveBeenCalled();
});

it("plus and emoji trays have no X button, keep plus icon, and switch/close cleanly including system Back", async () => {
  const backHandlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
  const removeSpy = jest.fn();
  const addSpy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_ev, fn) => {
    backHandlers.push(fn);
    return { remove: removeSpy };
  });

  mount();
  await pressTestID("chat-plus-button");
  expect(byTestID("chat-plus-tray")).toBeTruthy();
  expect(allByTestID("plus-tray-close")).toHaveLength(0);
  expect(byTestID("chat-plus-button").findByType(AppIcon).props.name).toBe("plus");
  expect(tree.root.findAllByProps({ testID: "gymstar-sheet-backdrop" })).toHaveLength(0);
  expect(byTestID("plus-tile-plan")).toBeTruthy();
  expect(byTestID("plus-tile-metrics")).toBeTruthy();

  const json = JSON.stringify(tree.toJSON());
  for (const excluded of ["Vị trí", "Game", "Hình ảnh AI", "Ghi tin nhắn âm thanh"]) {
    expect(json).not.toContain(excluded);
  }

  // Toggle closed with the same + button
  await pressTestID("chat-plus-button");
  expect(allByTestID("chat-plus-tray")).toHaveLength(0);

  // Switch between +, photo, and emoji (only one tray open at a time)
  await pressTestID("chat-plus-button");
  expect(byTestID("chat-plus-tray")).toBeTruthy();

  await pressTestID("chat-album-button");
  expect(allByTestID("chat-plus-tray")).toHaveLength(0);
  expect(byTestID("inline-photo-picker")).toBeTruthy();
  await pressTestID("photo-grid-item-a1");

  await pressLabel("Biểu tượng cảm xúc");
  expect(allByTestID("inline-photo-picker")).toHaveLength(0);
  expect(byTestID("chat-emoji-tray")).toBeTruthy();
  expect(tree.root.findAllByProps({ accessibilityLabel: "Đóng biểu tượng cảm xúc" })).toHaveLength(0);
  await pressLabel("Chèn 😊");
  expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn😊");

  // Re-open same emoji button closes it
  await pressLabel("Biểu tượng cảm xúc");
  expect(allByTestID("chat-emoji-tray")).toHaveLength(0);

  // Open photo tray and close via system Back without losing text or selected photo
  await pressTestID("chat-album-button");
  expect(byTestID("inline-photo-picker")).toBeTruthy();
  act(() => {
    const handled = backHandlers.at(-1)?.({} as never);
    expect(handled).toBe(true);
  });
  await flush();
  expect(allByTestID("inline-photo-picker")).toHaveLength(0);
  expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn😊");
  expect(send).not.toHaveBeenCalled();

  await pressTestID("chat-album-button");
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();

  addSpy.mockRestore();
});

it("blocks duplicate rapid sends while photo upload is in flight", async () => {
  let resolveSend!: (v: unknown) => void;
  send.mockImplementationOnce(() => new Promise((r) => { resolveSend = r; }));

  mount();
  await pressTestID("chat-album-button");
  await pressTestID("photo-grid-item-a1");

  act(() => {
    pressableByTestID("photo-send-button").props.onPress();
    pressableByTestID("photo-send-button").props.onPress();
  });
  await flush();
  expect(send).toHaveBeenCalledTimes(1);

  await act(async () => { resolveSend({ messageId: "done" }); });
});

it("in Expo Go renders a single horizontal preview strip with add-more tile, blocks duplicates, and skips MediaLibrary", async () => {
  mockNativeExpoGo = true;
  systemPicker
    .mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: "file:///picker/run1.png", fileName: "IMG_001.png", mimeType: "image/png", fileSize: 1024, assetId: "asset-1" },
      ],
    })
    .mockResolvedValueOnce({
      canceled: false,
      assets: [
        // Re-picking the same asset (even with a new temp URI) must not duplicate
        { uri: "file:///picker/run2-copy.png", fileName: "IMG_001.png", mimeType: "image/png", fileSize: 1024, assetId: "asset-1" },
        { uri: "file:///picker/run2-new.png", fileName: "IMG_002.png", mimeType: "image/png", fileSize: 2048, assetId: "asset-2" },
      ],
    })
    .mockResolvedValueOnce({ canceled: true, assets: [] });

  try {
    mount();
    await pressTestID("chat-album-button");

    expect(getPerm).not.toHaveBeenCalled();
    expect(reqPerm).not.toHaveBeenCalled();
    expect(getAssets).not.toHaveBeenCalled();
    expect(allByTestID("photo-permission-denied")).toHaveLength(0);
    expect(allByTestID("media-library-grid")).toHaveLength(0);

    // Single horizontal strip with 1 selected photo + "Chọn thêm ảnh" tile at the end
    expect(byTestID("selected-photos-strip")).toBeTruthy();
    expect(byTestID("web-add-photo-tile")).toBeTruthy();
    expect(byTestID("remove-selected-photo-1")).toBeTruthy();
    expect(allByTestID("remove-selected-photo-2")).toHaveLength(0);
    // Ensure each selected photo URI appears only once (not duplicated in a second grid)
    const images = byTestID("inline-photo-picker").findAllByType(Image);
    expect(images).toHaveLength(1);

    // Pick again with duplicate asset-1 + new asset-2 -> only asset-2 added
    await pressTestID("web-add-photo-tile");
    expect(byTestID("remove-selected-photo-1")).toBeTruthy();
    expect(byTestID("remove-selected-photo-2")).toBeTruthy();
    expect(allByTestID("remove-selected-photo-3")).toHaveLength(0);
    expect(byTestID("inline-photo-picker").findAllByType(Image)).toHaveLength(2);

    // Canceling add-more preserves existing text and selected photos
    await pressTestID("web-add-photo-tile");
    expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn");
    expect(byTestID("inline-photo-picker").findAllByType(Image)).toHaveLength(2);
  } finally {
    mockNativeExpoGo = false;
  }
});

it.each(["direct", "group", "coaching"])("keeps %s composer mounted across foreground verification", async route => {
  mockNativeExpoGo = true;
  let finish!: (result: unknown) => void;
  systemPicker.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const target = { channel: route === "coaching" ? "COACHING" : "SOCIAL", thread: route, live: () => current };
  const app = () => <ChatbotSessionProvider><ComposerHarness target={target} group={route === "group"} /></ChatbotSessionProvider>;
  act(() => { tree = renderer.create(app()); });
  act(() => byTestID("composer-text-input").props.onChangeText("draft"));
  await pressTestID("chat-album-button");
  mockGate = "checking";
  act(() => tree.update(app()));
  await act(async () => finish({ canceled: false, assets: [{ uri: "file:///cache/picked.png", mimeType: "image/png" }] }));
  await flush();
  expect(releaseLocal).not.toHaveBeenCalled();
  expect(byTestID("chat-photo-return")).toBeTruthy();
  expect(tree.root.findAllByProps({children:"Đang xác minh phiên…"})).toHaveLength(0);
  expect(tree.root.findByProps({importantForAccessibility: "no-hide-descendants"}).props.pointerEvents).toBe("none");
  expect(pressableByTestID("photo-send-button").props.disabled).toBe(true);
  await pressTestID("photo-send-button");
  expect(send).not.toHaveBeenCalled();
  mockGate = null;
  act(() => tree.update(app()));
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  expect(byTestID("composer-text-input").props.value).toBe("draft");
  expect(byTestID("chat-photo-return")).toBeUndefined();
  send.mockResolvedValueOnce({ messageId: "ok" });
  await pressTestID("photo-send-button");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toMatchObject({ channel: target.channel, thread: route });
});

it("returns from cancellation without a modal and does not mask later session checks", async () => {
  mockNativeExpoGo = true;
  let cancel!: (result: unknown) => void;
  systemPicker.mockReturnValueOnce(new Promise(resolve => { cancel = resolve; }));
  const app = () => <ChatbotSessionProvider><ComposerHarness /></ChatbotSessionProvider>;
  act(() => { tree = renderer.create(app()); });
  await pressTestID("chat-album-button");
  mockGate = "checking";
  act(() => tree.update(app()));
  expect(byTestID("chat-photo-return")).toBeTruthy();
  mockGate = null;
  act(() => tree.update(app()));
  await act(async () => cancel({ canceled: true }));
  expect(byTestID("chat-photo-return")).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
  mockGate = "checking";
  act(() => tree.update(app()));
  expect(byTestID("chat-photo-return")).toBeUndefined();
  expect(tree.root.findAllByProps({children:"Đang xác minh phiên…"}).length).toBeGreaterThan(0);
});

it("disposes late picker results when the authenticated account changes", async () => {
  mockNativeExpoGo = true;
  let finish!: (result: unknown) => void;
  systemPicker.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const app = (account: string) => <ChatbotSessionProvider key={account}><ComposerHarness /></ChatbotSessionProvider>;
  act(() => { tree = renderer.create(app("first")); });
  await pressTestID("chat-album-button");
  act(() => tree.update(app("second")));
  await act(async () => finish({ canceled: false, assets: [{ uri: "file:///cache/obsolete.png" }] }));
  expect(releaseLocal).toHaveBeenCalledWith("file:///cache/obsolete.png");
  expect(byTestID("remove-selected-photo-1")).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

it("keeps previews offline but disposes private files after verification is denied", async () => {
  mockNativeExpoGo = true;
  const app = () => <ChatbotSessionProvider><ComposerHarness /></ChatbotSessionProvider>;
  act(() => { tree = renderer.create(app()); });
  systemPicker.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/denied.png" }] });
  await pressTestID("chat-album-button");
  mockGate = "offline";
  act(() => tree.update(app()));
  expect(releaseLocal).not.toHaveBeenCalled();
  mockGate = "denied";
  act(() => tree.update(app()));
  expect(releaseLocal).toHaveBeenCalledWith("file:///cache/denied.png");
  expect(byTestID("chat-composer-row")).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

it("does not send to a stale conversation resolved after focus loss", async () => {
  mockNativeExpoGo = true;
  let resolve!: (id:string) => void;
  const onThreadResolved = jest.fn();
  mount({ target: {channel:"COACHING", thread:"", live:()=>current},
    ensureThread: () => new Promise<string>(done => { resolve = done; }), onThreadResolved });
  systemPicker.mockResolvedValueOnce({ canceled:false, assets:[{uri:"file:///cache/late.png"}] });
  await pressTestID("chat-album-button");
  await pressTestID("photo-send-button");
  current = false;
  await act(async () => resolve("obsolete"));
  expect(send).not.toHaveBeenCalled();
  expect(onThreadResolved).not.toHaveBeenCalled();
});

it("keeps an Expo Go album after a partial upload and retries only the unconfirmed key", async () => {
  mockNativeExpoGo = true;
  mount();
  systemPicker.mockResolvedValueOnce({ canceled: false, assets: [
    { uri:"file:///cache/first.png", assetId:"first" },
    { uri:"file:///cache/second.png", assetId:"second" },
  ] });
  await pressTestID("chat-album-button");
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValueOnce({messageId:"one"}).mockRejectedValueOnce(new Error("Mất mạng"))
    .mockResolvedValueOnce({messageId:"two"});
  await pressTestID("photo-send-button");
  expect(byTestID("remove-selected-photo-1")).toBeTruthy();
  expect(byTestID("remove-selected-photo-2")).toBeUndefined();
  await pressTestID("photo-send-button");
  expect(send.mock.calls.map(([, draft]) => draft.assetId)).toEqual(["first", "second", "second"]);
  expect(send.mock.calls[2][1].key).toBe(send.mock.calls[1][1].key);
});

describe("photo picker inside the student coach dialog", () => {
  let client: QueryClient;
  const conversation = {
    id: "thread", studentId: "s", trainerId: "t", coachingPeriodId: "period",
    createdAt: "2026-12-16T00:00:00Z", updatedAt: "2026-12-16T00:00:00Z", sendAllowed: true,
  };

  async function waitForRender(check: () => boolean) {
    for (let attempt = 0; attempt < 80 && !check(); attempt++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
    expect(check()).toBe(true);
  }

  async function openDialog(existing: boolean) {
    mockNativeExpoGo = true;
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    let created = existing;
    jest.mocked(chatApi.conversations).mockImplementation(async () => ({
      items: created ? [conversation] : [], page: 0, size: 20, hasMore: false,
    }));
    jest.mocked(chatApi.openCurrent).mockImplementation(async () => {
      created = true;
      return conversation;
    });
    jest.mocked(chatApi.conversation).mockResolvedValue(conversation);
    jest.mocked(chatApi.messages).mockResolvedValue({ items: [], page: 0, size: 30, hasMore: false });
    const props = {
      relationship: { studentId: "s", trainerId: "t", counterparty: { displayName: "Coach" } } as CoachingRelationship,
      periodId: "period", draftStore: createChatDraftStore("student"), onClose: jest.fn(),
    };
    const app = () => <QueryClientProvider client={client}>
      <ChatbotSessionProvider><CoachChatModal {...props} /></ChatbotSessionProvider>
    </QueryClientProvider>;
    act(() => { tree = renderer.create(app()); });
    await waitForRender(() => !!byTestID("chat-album-button"));
    return app;
  }

  afterEach(() => { client.clear(); });

  it.each([
    { existing: true, retry: false }, { existing: false, retry: false },
    { existing: true, retry: true }, { existing: false, retry: true },
  ])("retains all photos during inbox refresh, existing=$existing, retry=$retry", async ({ existing, retry }) => {
    await openDialog(existing);
    systemPicker.mockResolvedValueOnce({ canceled: false, assets: ["a", "b", "c"].map(assetId => ({
      assetId, uri: `file:///cache/${assetId}.png`, mimeType: "image/png",
    })) });
    await pressTestID("chat-album-button");
    expect(byTestID("remove-selected-photo-3")).toBeTruthy();
    let settleSecond!: () => void;
    send.mockResolvedValueOnce({ messageId: "one" })
      .mockImplementationOnce(() => new Promise((resolve, reject) => {
        settleSecond = () => retry ? reject(new Error("Mất mạng")) : resolve({ messageId: "two" });
      }));
    if (retry) send.mockResolvedValueOnce({ messageId: "two" });
    send.mockResolvedValueOnce({ messageId: "three" });
    act(() => { pressableByTestID("photo-send-button").props.onPress(); });
    await waitForRender(() => send.mock.calls.length === 2 &&
      client.getQueryData(["chat", "s", "STUDENT", "coach-current", "period"]) === "thread");
    await act(async () => settleSecond());
    if (retry) {
      await waitForRender(() => !!pressableByTestID("photo-send-button") && !pressableByTestID("photo-send-button").props.disabled);
      expect(byTestID("remove-selected-photo-2")).toBeTruthy();
      expect(releaseLocal).not.toHaveBeenCalledWith("file:///cache/c.png");
      await pressTestID("photo-send-button");
      expect(send.mock.calls[1][1].key).toEqual(send.mock.calls[2][1].key);
    }
    expect(send.mock.calls.map(([, draft]) => draft.assetId)).toEqual(retry ? ["a", "b", "b", "c"] : ["a", "b", "c"]);
    expect(send.mock.calls.every(([target]) => target.thread === "thread")).toBe(true);
    expect(chatApi.openCurrent).toHaveBeenCalledTimes(existing ? 0 : 1);
  });

  it("can adopt a new conversation after the first system selection is canceled", async () => {
    await openDialog(false);
    systemPicker.mockResolvedValueOnce({ canceled: true, assets: null });
    await pressTestID("chat-album-button");
    act(() => { client.setQueryData(["chat", "s", "STUDENT", "coach-current", "period"], "thread"); });
    await waitForRender(() => jest.mocked(chatApi.conversation).mock.calls.some(([id]) => id === "thread"));
    expect(send).not.toHaveBeenCalled();
  });

  it("conceals the native dialog itself until verification finishes, then restores the draft", async () => {
    const app = await openDialog(true);
    let finish!: (result: unknown) => void;
    systemPicker.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await pressTestID("chat-album-button");
    mockGate = "checking";
    act(() => tree.update(app()));
    await act(async () => finish({ canceled: false, assets: [{ uri: "file:///cache/private.png", mimeType: "image/png" }] }));
    const modal = tree.root.findByType(Modal);
    expect(modal.findByProps({ testID: "chat-photo-return" })).toBeTruthy();
    const body = modal.findByProps({ testID: "coach-chat-content" });
    expect(body.props.pointerEvents).toBe("none");
    expect(body.props.style.opacity).toBe(0);
    expect(body.props.accessibilityElementsHidden).toBe(true);
    expect(body.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(pressableByTestID("photo-send-button").props.disabled).toBe(true);
    expect(send).not.toHaveBeenCalled();
    mockGate = null;
    act(() => tree.update(app()));
    expect(byTestID("chat-photo-return")).toBeUndefined();
    expect(byTestID("remove-selected-photo-1")).toBeTruthy();
    expect(pressableByTestID("photo-send-button").props.disabled).toBe(false);
    mockGate = "offline";
    act(() => tree.update(app()));
    expect(byTestID("coach-chat-content").props.pointerEvents).toBe("none");
    mockGate = "denied";
    act(() => tree.update(app()));
    expect(byTestID("coach-chat-content")).toBeUndefined();
    expect(releaseLocal).toHaveBeenCalledWith("file:///cache/private.png");
  });
});
