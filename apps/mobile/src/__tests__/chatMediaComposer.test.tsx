import React, { useState } from "react";
import renderer, { act } from "react-test-renderer";
import { BackHandler, Keyboard } from "react-native";
import * as Picker from "expo-image-picker";
import Constants, { ExecutionEnvironment } from "expo-constants";
let mockNativeExpoGo = false;
jest.mock('expo', () => ({ ...jest.requireActual('expo'), isRunningInExpoGo: () => mockNativeExpoGo }));
import * as MediaLibrary from "expo-media-library/legacy";
import { ChatContentComposer } from "@/features/chat/ChatContentComposer";
import { ChatTextEntry } from "@/features/chat/ChatTextEntry";
import { AppIcon } from "@/design-system/components/AppIcon";
import { contentApi } from "@/services/chatContentApi";

const mockCameraTakePicture = jest.fn();
jest.mock("expo-constants", () => {
  const actual = jest.requireActual("expo-constants");
  return { ...actual, __esModule: true, default: { ...actual.default, executionEnvironment: "bare" } };
});
let mockCameraPerm = { granted: true, canAskAgain: true };
const mockRequestCameraPerm = jest.fn(async () => mockCameraPerm);

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));
jest.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ user: { timezone: "Asia/Ho_Chi_Minh" } }),
}));
jest.mock("expo-camera", () => {
  const React = require("react");
  const { View } = require("react-native");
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
    const images = byTestID("inline-photo-picker").findAllByType(require("react-native").Image);
    expect(images).toHaveLength(1);

    // Pick again with duplicate asset-1 + new asset-2 -> only asset-2 added
    await pressTestID("web-add-photo-tile");
    expect(byTestID("remove-selected-photo-1")).toBeTruthy();
    expect(byTestID("remove-selected-photo-2")).toBeTruthy();
    expect(allByTestID("remove-selected-photo-3")).toHaveLength(0);
    expect(byTestID("inline-photo-picker").findAllByType(require("react-native").Image)).toHaveLength(2);

    // Canceling add-more preserves existing text and selected photos
    await pressTestID("web-add-photo-tile");
    expect(byTestID("composer-text-input").props.value).toBe("Tin đang soạn");
    expect(byTestID("inline-photo-picker").findAllByType(require("react-native").Image)).toHaveLength(2);
  } finally {
    mockNativeExpoGo = false;
  }
});
