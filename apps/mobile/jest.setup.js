const { jest } = require('@jest/globals');

// Mock expo-secure-store in memory for tests
const mockStore = new Map();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key, value) => {
    mockStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key) => {
    mockStore.delete(key);
  }),
  // helper to inspect or reset store in tests
  __resetStore: () => mockStore.clear(),
  __getStore: () => mockStore,
}));

// Jest has no native audio module. Recorder lifecycle tests supply a controlled recorder.
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  createAudioPlayer: jest.fn(),
  useAudioRecorder: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn(async () => {}),
}));

// Mock expo-splash-screen
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

// Mock expo-router
jest.mock('expo-router', () => ({
  usePreventRemove: jest.fn(),
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
}));

// Mock react-native-gesture-handler safely for Jest tests
jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const { View } = require('react-native');
  const makePan = () => {
    const handlers = {};
    const chain = {
      runOnJS: () => chain,
      enabled: (value) => { handlers.enabled = value; return chain; },
      activateAfterLongPress: (ms) => { handlers.activateAfterLongPress = ms; return chain; },
      maxPointers: (count) => { handlers.maxPointers = count; return chain; },
      shouldCancelWhenOutside: (value) => { handlers.shouldCancelWhenOutside = value; return chain; },
      activeOffsetX: () => chain,
      failOffsetY: () => chain,
      onBegin: (fn) => { handlers.onBegin = fn; return chain; },
      onTouchesMove: (fn) => { handlers.onTouchesMove = fn; return chain; },
      onTouchesCancelled: (fn) => { handlers.onTouchesCancelled = fn; return chain; },
      onStart: (fn) => { handlers.onStart = fn; return chain; },
      onUpdate: (fn) => { handlers.onUpdate = fn; return chain; },
      onEnd: (fn) => { handlers.onEnd = fn; return chain; },
      onFinalize: (fn) => { handlers.onFinalize = fn; return chain; },
      __handlers: handlers,
    };
    return chain;
  };
  return {
    GestureHandlerRootView: (props) => React.createElement(View, props),
    GestureDetector: ({ gesture, children }) =>
      React.createElement(View, { testID: 'gesture-detector', __gesture: gesture }, children),
    Gesture: { Pan: makePan },
  };
});

// Mock react-native-reanimated safely for Jest tests
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  return {
    __esModule: true,
    default: { View, Text },
    View,
    Text,
    useSharedValue: (initial) => {
      const ref = React.useRef(null);
      if (!ref.current) {
        const sv = {
          value: initial,
          set: (next) => {
            sv.value = typeof next === 'function' ? next(sv.value) : next;
          },
          get: () => sv.value,
        };
        ref.current = sv;
      }
      return ref.current;
    },
    useAnimatedStyle: (updater) => updater(),
    runOnJS: (fn) => fn,
    Easing: { linear: (t) => t, out: (e) => e, cubic: (t) => t },
    Keyframe: class Keyframe {
      duration() { return this; }
    },
  };
});
