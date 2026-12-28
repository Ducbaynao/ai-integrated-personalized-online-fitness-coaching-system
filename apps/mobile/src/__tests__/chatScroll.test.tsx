import React, { useEffect } from "react";
import renderer, { act } from "react-test-renderer";
import { Platform, View } from "react-native";
import { useChatScroll } from "@/features/chat/useChatScroll";

let mockMotion=true;
jest.mock('@/features/chat/MotionSurface',()=>({chatMotionEnabled:()=>mockMotion}));

const nativePlatform = Platform.OS;
let pagination: any;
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
  const hook = useChatScroll(ids, pagination);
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
          measureInWindow: (cb: any) => cb(0, 0, 360, 500),
        }),
      });
    } else {
      tree.update(<Harness ids={ids} onUpdate={captureHook} />);
    }
  });
}

function fireScroll(y: number, contentHeight: number, viewportHeight = 500, key?: string) {
  act(() => {
    if (key) latestHook.onHistoryKeyDown({ key });
    else latestHook.beginUserScroll();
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
  scrollToMock.mockReset();
  mockMotion=true;
  pagination = undefined;
  Platform.OS = 'web';
  tree = undefined as unknown as renderer.ReactTestRenderer;
});

afterEach(() => {
  act(() => tree?.unmount());
  Platform.OS = nativePlatform;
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

it('anchors the same visible message when older and newer rows arrive together', async () => {
  pagination = { enabled:true, hasMore:true, isFetching:false, isError:false, pageKey:'cursor', fetchOlder:jest.fn(async()=>{}) };
  renderIds(['m10','m11','m12']);
  let offset=120, documentY=200;
  latestHook.registerMessage('m10',{measureInWindow:cb=>cb(0,documentY-offset,360,100)});
  scrollToMock.mockImplementation(({y})=>{offset=y;});
  fireScroll(400,1000); fireScroll(120,1000);
  await act(async()=>{await Promise.resolve();});
  expect(pagination.fetchOlder).toHaveBeenCalledTimes(1);
  scrollToEndMock.mockClear();
  documentY+=450;
  await act(async()=>renderIds(['m7','m8','m9','m10','m11','m12','m13']));
  await act(async()=>latestHook.onContentSizeChange(360,1650));
  expect(scrollToMock).toHaveBeenLastCalledWith({y:570,animated:false});
  expect(scrollToEndMock).not.toHaveBeenCalled();
  expect(latestHook.hasNewMessages).toBe(true);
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

it.each(['Home', 'PageUp', 'ArrowUp'])('loads only once on keyboard scroll via %s', async key => {
  const fetchOlder = jest.fn(() => new Promise(() => {}));
  pagination = { enabled: true, hasMore: true, isFetching: false, isError: false, pageKey: 'keyboard', fetchOlder };
  renderIds(['m10', 'm11']);
  fireScroll(900, 1400, 500, 'Tab');
  fireScroll(0, 1400, 500, key);
  fireScroll(0, 1400, 500, key);
  await act(async () => { await Promise.resolve(); });
  expect(fetchOlder).toHaveBeenCalledTimes(1);
});

it('automatically requests older messages near the top and deduplicates scroll events', async () => {
 const fetchOlder = jest.fn(() => new Promise(() => {}));
 pagination = { enabled: true, hasMore: true, isFetching: false, isError: false, pageKey: 'cursor1', fetchOlder };
 renderIds(['m10','m11']); fireScroll(400,1400); fireScroll(150,1400); fireScroll(100,1400);
 await act(async()=>{await Promise.resolve();});
 expect(fetchOlder).toHaveBeenCalledTimes(1);
});

it('blocks duplicate/failed/exhausted cursors and allows an explicit retry', async()=>{
 const fetchOlder=jest.fn(async()=>{});
 pagination={enabled:true,hasMore:true,isFetching:false,isError:false,pageKey:'cursor',fetchOlder};
 renderIds(['m1','m2']); fireScroll(400,1400); fireScroll(100,1400);
 await act(async()=>{await Promise.resolve();});
 fireScroll(120,1400); fireScroll(80,1400); await act(async()=>{await Promise.resolve();});
 expect(fetchOlder).toHaveBeenCalledTimes(1);
 pagination={...pagination,isError:true}; renderIds(['m1','m2']);
 fireScroll(120,1400);fireScroll(80,1400);await act(async()=>{await Promise.resolve();});
 expect(fetchOlder).toHaveBeenCalledTimes(1);
 await act(async()=>latestHook.retryOlder()); expect(fetchOlder).toHaveBeenCalledTimes(2);
 pagination={...pagination,hasMore:false};renderIds(['m1','m2']);
 await act(async()=>latestHook.retryOlder());expect(fetchOlder).toHaveBeenCalledTimes(2);
});
it('does not fetch during refetch or after permission loss',async()=>{
 const fetchOlder=jest.fn(async()=>{});
 pagination={enabled:true,hasMore:true,isFetching:true,isError:false,pageKey:'cursor',fetchOlder};
 renderIds(['m1','m2']);fireScroll(400,1400);fireScroll(100,1400);
 await act(async()=>{await Promise.resolve();});expect(fetchOlder).not.toHaveBeenCalled();
 pagination={...pagination,isFetching:false,enabled:false};renderIds(['m1','m2']);
 await act(async()=>latestHook.retryOlder());expect(fetchOlder).not.toHaveBeenCalled();
});

it('queues the near-top intent while background refetch is active',async()=>{
 const fetchOlder=jest.fn(async()=>{});
 pagination={enabled:true,hasMore:true,isFetching:true,isError:false,pageKey:'cursor',fetchOlder};
 renderIds(['m1','m2']);fireScroll(400,1400);fireScroll(120,1400);
 await act(async()=>{await Promise.resolve();}); expect(fetchOlder).not.toHaveBeenCalled();
 pagination={...pagination,isFetching:false};
 await act(async()=>renderIds(['m1','m2']));expect(fetchOlder).toHaveBeenCalledTimes(1);
});
it('never starts an old-thread request after unmount during anchor measurement',async()=>{
 const fetchOlder=jest.fn(async()=>{});
 pagination={enabled:true,hasMore:true,isFetching:false,isError:false,pageKey:'cursor',fetchOlder};
 renderIds(['m1','m2']);
 let finish!: any;
 (latestHook.scrollRef as any).current.measureInWindow=(cb:any)=>{finish=cb;};
 fireScroll(400,1400);fireScroll(120,1400);
 act(()=>tree.unmount());
 await act(async()=>finish(0,0,360,500));
 expect(fetchOlder).not.toHaveBeenCalled();
});

it('delegates native prepend anchoring to ScrollView without a second JS correction',async()=>{
 Platform.OS='ios';
 pagination={enabled:true,hasMore:true,isFetching:false,isError:false,pageKey:'cursor',fetchOlder:jest.fn(async()=>{})};
 renderIds(['m1','m2']);
 expect(latestHook.maintainVisibleContentPosition).toEqual({minIndexForVisible:1});
 expect(latestHook.historyScrollStyle).toBeUndefined();
 fireScroll(400,1400);fireScroll(120,1400); await act(async()=>{await Promise.resolve();});
 scrollToEndMock.mockClear();scrollToMock.mockClear();
 renderIds(['old','m1','m2']);act(()=>latestHook.onContentSizeChange(390,1600));
 expect(scrollToMock).not.toHaveBeenCalled();expect(scrollToEndMock).not.toHaveBeenCalled();
});

it('uses synchronous Web rectangles and disables browser anchoring to avoid double correction',async()=>{
 const fetchOlder=jest.fn(async()=>{}), nativeMeasure=jest.fn();
 pagination={enabled:true,hasMore:true,isFetching:false,isError:false,pageKey:'first',fetchOlder};
 renderIds(['m1','m2']);
 expect(latestHook.historyScrollStyle?.overflowAnchor).toBe('none');
 expect(latestHook.maintainVisibleContentPosition).toBeUndefined();
 let offset=120,documentY=200;
 latestHook.registerMessage('m1',{measureInWindow:nativeMeasure,getBoundingClientRect:()=>({top:documentY-offset,width:390,height:60})});
 scrollToMock.mockImplementation(({y})=>{offset=y;});
 fireScroll(500,1400);fireScroll(120,1400);await act(async()=>{await Promise.resolve();});
 documentY+=300;
 await act(async()=>renderIds(['old','m1','m2']));
 expect(scrollToMock).toHaveBeenLastCalledWith({y:420,animated:false});
 expect(documentY-offset).toBe(80);expect(nativeMeasure).not.toHaveBeenCalled();
 pagination={...pagination,pageKey:'next'};renderIds(['old','m1','m2']);
 fireScroll(420,1700);await act(async()=>{await Promise.resolve();});
 expect(fetchOlder).toHaveBeenCalledTimes(1);
});

it('does not follow content growth from a timestamp toggle or unchanged refetch layout', () => {
  renderIds(['m1','m2']);
  act(() => latestHook.onContentSizeChange(360,1000));
  scrollToEndMock.mockClear();
  act(() => latestHook.onContentSizeChange(360,1000));
  expect(scrollToEndMock).not.toHaveBeenCalled();
  act(() => latestHook.inspectMessage('m2'));
  act(() => latestHook.onContentSizeChange(360,1024));
  renderIds(['m1','m2','m3']);
  expect(scrollToEndMock).not.toHaveBeenCalled();
  expect(latestHook.hasNewMessages).toBe(true);
});

it('rebases a retained Web anchor on the inspected row while an older page and incoming row arrive', async () => {
  let resolve!: () => void;
  pagination={enabled:true,hasMore:true,isFetching:false,isError:false,pageKey:'cursor',fetchOlder:jest.fn(()=>new Promise<void>(done=>{resolve=done;}))};
  renderIds(['m1','m2']);
  let offset=120, top1=200, top2=280;
  const rect = (top:number)=>({top:top-offset,width:390,height:60});
  latestHook.registerMessage('m1',{measureInWindow:jest.fn(),getBoundingClientRect:()=>rect(top1)});
  latestHook.registerMessage('m2',{measureInWindow:jest.fn(),getBoundingClientRect:()=>rect(top2)});
  scrollToMock.mockImplementation(({y})=>{offset=y;});
  fireScroll(500,1400);fireScroll(120,1400);
  await act(async()=>{await Promise.resolve();});
  scrollToMock.mockClear();scrollToEndMock.mockClear();
  act(()=>latestHook.inspectMessage('m2'));
  act(()=>latestHook.onContentSizeChange(390,1424));
  await act(async()=>{await Promise.resolve();});
  expect(scrollToMock).not.toHaveBeenCalled();
  top1+=300;top2+=300;
  await act(async()=>renderIds(['older','m1','m2','incoming']));
  expect(scrollToMock).toHaveBeenLastCalledWith({y:420,animated:false});
  expect(top2-offset).toBe(160);
  expect(scrollToEndMock).not.toHaveBeenCalled();
  await act(async()=>{resolve();});
});

it('pins newest after delayed viewport and media layout without loading history from initial scroll events',()=>{
 pagination={enabled:true,hasMore:false,isFetching:false,isError:false,pageKey:'initial',fetchOlder:jest.fn()};
 renderIds(['new1','new2']);scrollToEndMock.mockClear();
 act(()=>latestHook.onScroll({nativeEvent:{contentOffset:{x:0,y:0},contentSize:{width:360,height:1500},layoutMeasurement:{width:360,height:500}}} as never));
 act(()=>latestHook.onContentSizeChange(360,1700));
 act(()=>latestHook.onLayout());
 expect(scrollToEndMock).toHaveBeenCalledWith({animated:false});
});

it('does not re-enable bottom following from a layout-generated scroll while inspecting time',()=>{
 renderIds(['m1','m2']);act(()=>latestHook.inspectMessage('m2'));scrollToEndMock.mockClear();
 act(()=>latestHook.onScroll({nativeEvent:{contentOffset:{x:0,y:500},contentSize:{width:390,height:1024},layoutMeasurement:{width:390,height:500}}} as never));
 act(()=>latestHook.onContentSizeChange(390,1048));
 expect(scrollToEndMock).not.toHaveBeenCalled();
});

it('keeps automatic and explicit jumps immediate with reduced motion',()=>{
  mockMotion=false;
  renderIds(['a']);
  scrollToEndMock.mockClear();
  renderIds(['a','b']);
  expect(scrollToEndMock).toHaveBeenLastCalledWith({animated:false});
  act(()=>latestHook.scrollToBottom(true));
  expect(scrollToEndMock).toHaveBeenCalledTimes(2);
  expect(scrollToEndMock).not.toHaveBeenCalledWith({animated:true});
});
