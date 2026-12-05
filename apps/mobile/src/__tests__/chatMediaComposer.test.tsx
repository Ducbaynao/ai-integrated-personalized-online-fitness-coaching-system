import React from "react";
import renderer, { act } from "react-test-renderer";
import * as Picker from "expo-image-picker";
import { ChatContentComposer } from "@/features/chat/ChatContentComposer";
import { contentApi } from "@/services/chatContentApi";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));
jest.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ user: { timezone: "Asia/Ho_Chi_Minh" } }),
}));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("@/services/chatContentApi", () => ({
  ...jest.requireActual("@/services/chatContentApi"),
  contentApi: { media: jest.fn() },
}));
jest.mock("@/features/chat/chatMediaFiles", () => ({
  releaseLocal: jest.fn(),
  stopPlayback: jest.fn(),
}));

const asset = (name: string) => ({
  uri: "file:///cache/" + name,
  fileName: name,
  mimeType: "image/png",
  fileSize: 1024,
});
const album = Picker.launchImageLibraryAsync as jest.Mock;
const send = contentApi.media as jest.Mock;
let tree: renderer.ReactTestRenderer;
let current: boolean;
function mount() {
  act(() => {
    tree = renderer.create(
      <ChatContentComposer
        recipient="Bạn tập"
        target={{ channel: "SOCIAL", thread: "qa", live: () => current }}
        refresh={jest.fn()}
      />,
    );
  });
}
const control = (label: string) =>
  tree.root.findAll(
    (n) =>
      (n.props.label === label || n.props.accessibilityLabel === label) &&
      typeof n.props.onPress === "function",
  )[0];
async function press(label: string) {
  await act(async () => {
    await control(label).props.onPress();
  });
}
beforeEach(() => {
  jest.clearAllMocks();
  current = true;
});
afterEach(() => {
  act(() => tree?.unmount());
});

it("does not send on pick or cancel; removing one photo preserves the remaining order", async () => {
  album.mockResolvedValue({
    canceled: false,
    assets: [asset("a"), asset("b")],
  });
  mount();
  await press("Chọn ảnh từ album");
  expect(send).not.toHaveBeenCalled();
  await press("Bỏ ảnh 1");
  expect(send).not.toHaveBeenCalled();
  await press("Bỏ ảnh 1");
  expect(control("Xác nhận gửi")).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});
it("retries only the unacknowledged photo with its original key", async () => {
  album.mockResolvedValue({
    canceled: false,
    assets: [asset("a"), asset("b")],
  });
  send
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(new Error("response lost"))
    .mockResolvedValueOnce({});
  mount();
  await press("Chọn ảnh từ album");
  await press("Xác nhận gửi");
  expect(send.mock.calls.map((call) => call[1].name)).toEqual(["a", "b"]);
  const pending = send.mock.calls[1][1];
  await press("Thử gửi lại");
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[2][1]).toBe(pending);
});
it("discards a picker response after the account changes", async () => {
  let resolve!: (value: unknown) => void;
  album.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  mount();
  await press("Chọn ảnh từ album");
  current = false;
  await act(async () => resolve({ canceled: false, assets: [asset("old")] }));
  expect(control("Xác nhận gửi")).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});
