import React, { useEffect } from "react";
import renderer, { act } from "react-test-renderer";
import { View } from "react-native";
import { useChatScroll } from "@/features/chat/useChatScroll";

let latestHook: ReturnType<typeof useChatScroll>;
const scrollToEndMock = jest.fn();
const scrollToMock = jest.fn();

function Harness({
  ids,
  onUpdate,
}: {
  ids: string[];
  onUpdate: (hook: ReturnType<typeof useChatScroll>) => void;
}) {
  const hook = useChatScroll(ids);
  const { scrollRef, hasNewMessages } = hook;
  useEffect(() => {
    onUpdate(hook);
  }, [hook, onUpdate]);

  return (
    <View testID={hasNewMessages ? "has-new" : "no-new"}>
      {React.createElement("RCTScrollView", { ref: scrollRef as never })}
    </View>
  );
}

let tree: renderer.ReactTestRenderer;
const captureHook = (hook: ReturnType<typeof useChatScroll>) => {
  latestHook = hook;
};

function renderIds(ids: string[]) {
  act(() => {
    if (!tree) {
      tree = renderer.create(<Harness ids={ids} onUpdate={captureHook} />, {
        createNodeMock: () => ({
          scrollToEnd: scrollToEndMock,
          scrollTo: scrollToMock,
        }),
      });
    } else {
      tree.update(<Harness ids={ids} onUpdate={captureHook} />);
    }
  });
}

function fireScroll(y: number, contentHeight: number, viewportHeight = 500) {
  act(() => {
    latestHook.onScroll({
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 360, height: contentHeight },
        layoutMeasurement: { width: 360, height: viewportHeight },
      },
    } as never);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  tree = undefined as unknown as renderer.ReactTestRenderer;
});

afterEach(() => {
  act(() => tree?.unmount());
});

it("keeps view pinned to bottom on initial load and when receiving consecutive new messages at bottom", () => {
  renderIds(["m1", "m2", "m3"]);
  expect(scrollToEndMock).toHaveBeenCalledWith({ animated: false });
  expect(latestHook.hasNewMessages).toBe(false);

  scrollToEndMock.mockClear();
  renderIds(["m1", "m2", "m3", "m4"]);
  renderIds(["m1", "m2", "m3", "m4", "m5"]);
  expect(scrollToEndMock).toHaveBeenCalledTimes(2);
  expect(scrollToEndMock).toHaveBeenLastCalledWith({ animated: true });
  expect(latestHook.hasNewMessages).toBe(false);
});

it("preserves reading position when scrolled up, shows new-message indicator, and clears on tap or manual scroll to bottom", () => {
  renderIds(["m1", "m2", "m3"]);
  fireScroll(100, 1200, 500);
  scrollToEndMock.mockClear();

  renderIds(["m1", "m2", "m3", "m4"]);
  expect(scrollToEndMock).not.toHaveBeenCalled();
  expect(latestHook.hasNewMessages).toBe(true);

  act(() => {
    latestHook.scrollToBottom(true);
  });
  expect(scrollToEndMock).toHaveBeenCalledWith({ animated: true });
  expect(latestHook.hasNewMessages).toBe(false);

  fireScroll(150, 1400, 500);
  scrollToEndMock.mockClear();
  renderIds(["m1", "m2", "m3", "m4", "m5"]);
  expect(latestHook.hasNewMessages).toBe(true);

  fireScroll(900, 1400, 500);
  expect(latestHook.hasNewMessages).toBe(false);
});

it("preserves reading offset when loading older messages without jumping or showing new-message indicator", () => {
  renderIds(["m10", "m11", "m12"]);
  fireScroll(120, 1000, 500);
  scrollToEndMock.mockClear();
  scrollToMock.mockClear();

  act(() => {
    latestHook.markLoadingOlder();
  });
  renderIds(["m7", "m8", "m9", "m10", "m11", "m12"]);
  act(() => {
    latestHook.onContentSizeChange(360, 1450);
  });

  expect(scrollToMock).toHaveBeenCalledWith({ y: 570, animated: false });
  expect(scrollToEndMock).not.toHaveBeenCalled();
  expect(latestHook.hasNewMessages).toBe(false);
});

it("sticks to bottom on slow image load height increase only when already at bottom", () => {
  renderIds(["m1", "m2"]);
  fireScroll(500, 1000, 500);
  scrollToEndMock.mockClear();

  act(() => {
    latestHook.onContentSizeChange(360, 1240);
  });
  expect(scrollToEndMock).toHaveBeenCalledWith({ animated: false });

  fireScroll(100, 1240, 500);
  scrollToEndMock.mockClear();
  act(() => {
    latestHook.onContentSizeChange(360, 1500);
  });
  expect(scrollToEndMock).not.toHaveBeenCalled();
});

it("does not treat status updates or refetching the same message IDs as new messages", () => {
  renderIds(["m1", "m2", "m3"]);
  fireScroll(100, 1200, 500);
  scrollToEndMock.mockClear();

  renderIds(["m1", "m2", "m3"]);
  expect(latestHook.hasNewMessages).toBe(false);
  expect(scrollToEndMock).not.toHaveBeenCalled();
});
