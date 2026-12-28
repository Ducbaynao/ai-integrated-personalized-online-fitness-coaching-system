import React from 'react';
import renderer from 'react-test-renderer';
import { AppState, Platform, StyleSheet, Text } from 'react-native';
import { MetricRuler } from '@/features/measurements/MetricRuler';
import { bodyMetrics, bodyValueLabel } from '@/features/measurements/bodyMetricData';
import { BodyFigure } from '@/features/measurements/BodyFigure';
import { StudentTabShellProvider } from '@/features/daily-diary/StudentTabShellContext';

function getGestureHandlers(tree: renderer.ReactTestRenderer) {
  const detector = tree.root.findByProps({ testID: 'gesture-detector' });
  return detector.props.__gesture.__handlers as {
    enabled?: boolean;
    activateAfterLongPress?: number;
    maxPointers?: number;
    shouldCancelWhenOutside?: boolean;
    onStart?: () => void;
    onUpdate?: (event: { translationX: number; translationY: number }) => void;
    onEnd?: (event: { translationX: number; translationY: number }, success: boolean) => void;
    onFinalize?: (event: { translationX: number; translationY: number }, success: boolean) => void;
  };
}

function collectText(node: renderer.ReactTestInstance): string {
  return node.findAllByType(Text).map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? ''))).join(' ');
}

describe('body ruler UI-thread gestures and release boundary', () => {
  let tree: renderer.ReactTestRenderer;
  const commit = jest.fn();
  const manual = jest.fn();
  const lock = jest.fn();
  const scrollLock = jest.fn();
  let current = true;

  function mountWeight(value: number | null = null) {
    renderer.act(() => {
      tree = renderer.create(
        <MetricRuler
          label="Cân nặng"
          value={value}
          min={20}
          max={500}
          disabled={false}
          isCurrent={() => current}
          onPreviewLock={lock}
          onScrollLock={scrollLock}
          onManual={manual}
          onCommit={commit}
        />,
      );
    });
    return () => tree.root.findByProps({ testID: 'weight-ruler' });
  }

  function mountHeight(value: number | null = null, withShell = false) {
    const el = (
      <MetricRuler
        label="Chiều cao"
        value={value}
        min={50}
        max={260}
        vertical
        disabled={false}
        isCurrent={() => current}
        onPreviewLock={lock}
        onScrollLock={scrollLock}
        onManual={manual}
        onCommit={commit}
      />
    );
    renderer.act(() => {
      tree = renderer.create(
        withShell ? (
          <StudentTabShellProvider activeTab="profile" navigateToTab={jest.fn()}>
            {el}
          </StudentTabShellProvider>
        ) : (
          el
        ),
      );
    });
    return () => tree.root.findByProps({ testID: 'height-ruler' });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    current = true;
  });

  afterEach(() => {
    renderer.act(() => tree?.unmount());
  });

  it.each([70, 76.6, 80, 80.1, 90])('commits the last preview at %s kg, ignoring end-event drift', target => {
    const ruler = mountWeight(75);
    const handlers = getGestureHandlers(tree);
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: (75 - target) * 16, translationY: 0 });
    });
    expect(ruler().props.accessibilityValue.now).toBe(target);
    renderer.act(() => handlers.onEnd?.({ translationX: -240, translationY: 0 }, true));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(target);
  });

  it('does not write default value on tap/no-drag and commits exactly once on weight release', () => {
    mountWeight();
    const handlers = getGestureHandlers(tree);
    expect(handlers.maxPointers).toBe(1);
    expect(handlers.shouldCancelWhenOutside).toBe(false);

    // Activate & release without movement -> no commit
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onEnd?.({ translationX: 0, translationY: 0 }, true);
      handlers.onFinalize?.({ translationX: 0, translationY: 0 }, true);
    });
    expect(commit).not.toHaveBeenCalled();

    // Drag -32px (+2 kg from default 70 -> 72 kg) and release -> single commit
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: -32, translationY: 0 });
    });
    expect(lock).toHaveBeenCalledWith(true);
    expect(scrollLock).toHaveBeenCalledWith(true);
    expect(commit).not.toHaveBeenCalled();

    renderer.act(() => {
      handlers.onEnd?.({ translationX: -32, translationY: 0 }, true);
      handlers.onFinalize?.({ translationX: -32, translationY: 0 }, true);
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(72);
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(scrollLock).toHaveBeenLastCalledWith(false);
  });

  it('removes helper captions under weight ruler while preserving manual readout button', () => {
    mountWeight(62.5);
    const allText = collectText(tree.root);
    expect(allText).not.toContain('Trượt trái/phải');
    expect(allText).not.toContain('Giữ yên để nhập');
    const readout = tree.root.findByProps({ accessibilityLabel: 'Nhập chính xác Cân nặng' });
    renderer.act(() => readout.props.onPress());
    expect(manual).toHaveBeenCalledTimes(1);
  });

  it.each([
    [[40, 80, 120, 160], 80],
    [[160], 80],
    [[2000], 20],
    [[-8000], 500],
  ] as [number[], number][])('keeps the displayed tick on release after %j px', (steps, expected) => {
    const ruler = mountWeight(90);
    const handlers = getGestureHandlers(tree);
    renderer.act(() => handlers.onStart?.());
    for (const translationX of steps) {
      renderer.act(() => handlers.onUpdate?.({ translationX, translationY: 0 }));
    }
    expect(ruler().props.accessibilityValue.now).toBe(expected);
    // A release event can report the original coordinate after the last rendered frame.
    renderer.act(() => handlers.onEnd?.({ translationX: 0, translationY: 0 }, true));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(expected);
    expect(ruler().props.accessibilityValue.now).toBe(expected);
  });

  it('moves weight dial at 16px/kg, preserves fractions, and guards against stale background refetches during drag', () => {
    const ruler = mountWeight(70.5);
    expect(StyleSheet.flatten(ruler().props.style).height).toBe(70);

    let handlers = getGestureHandlers(tree);
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: -16, translationY: 0 });
    });
    expect(ruler().props.accessibilityValue.now).toBe(71.5);

    // Background refetch tries to update value prop mid-drag; must not overwrite user's active drag
    renderer.act(() => {
      tree.update(
        <MetricRuler
          label="Cân nặng"
          value={68.0}
          min={20}
          max={500}
          disabled={false}
          isCurrent={() => current}
          onPreviewLock={lock}
          onScrollLock={scrollLock}
          onManual={manual}
          onCommit={commit}
        />,
      );
    });
    handlers = getGestureHandlers(tree);
    expect(ruler().props.accessibilityValue.now).toBe(71.5);
    expect(commit).not.toHaveBeenCalled();

    renderer.act(() => {
      handlers.onEnd?.({ translationX: -16, translationY: 0 }, true);
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(71.5);
  });

  it('cancels cleanly on gesture fail, disabled change, stale session, and unmount', () => {
    const ruler = mountWeight(280.3);
    let handlers = getGestureHandlers(tree);

    // Failed finalize (e.g. cancelled) -> no commit, unlocks
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: -16, translationY: 0 });
      handlers.onFinalize?.({ translationX: -16, translationY: 0 }, false);
    });
    expect(commit).not.toHaveBeenCalled();
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(scrollLock).toHaveBeenLastCalledWith(false);

    // Disabled mid-drag -> cancels and discards preview
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: -16, translationY: 0 });
    });
    const retainedEnd = handlers.onEnd;
    renderer.act(() => {
      tree.update(
        <MetricRuler
          label="Cân nặng"
          value={280.3}
          min={20}
          max={500}
          disabled
          isCurrent={() => current}
          onPreviewLock={lock}
          onScrollLock={scrollLock}
          onManual={manual}
          onCommit={commit}
        />,
      );
    });
    expect(ruler().props.accessibilityValue.now).toBe(280.3);
    renderer.act(() => {
      retainedEnd?.({ translationX: -16, translationY: 0 }, true);
    });
    expect(commit).not.toHaveBeenCalled();

    // Stale session -> no commit
    renderer.act(() => {
      tree.update(
        <MetricRuler
          label="Cân nặng"
          value={280.3}
          min={20}
          max={500}
          disabled={false}
          isCurrent={() => current}
          onPreviewLock={lock}
          onScrollLock={scrollLock}
          onManual={manual}
          onCommit={commit}
        />,
      );
    });
    handlers = getGestureHandlers(tree);
    renderer.act(() => {
      handlers.onStart?.();
      handlers.onUpdate?.({ translationX: -16, translationY: 0 });
      current = false;
      handlers.onEnd?.({ translationX: -16, translationY: 0 }, true);
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it('activates height ruler on long press, shows centered cm popup overlay, locks scroll/tabs, and commits once on release', () => {
    const ruler = mountHeight(165);
    const handlers = getGestureHandlers(tree);
    expect(handlers.activateAfterLongPress).toBe(260);

    // Thumb hit area is at least 44x44
    const hitStyle = StyleSheet.flatten(
      tree.root.findAll(n => StyleSheet.flatten(n.props.style)?.width === 44 && StyleSheet.flatten(n.props.style)?.height === 44)[0].props.style,
    );
    expect(hitStyle.width).toBeGreaterThanOrEqual(44);
    expect(hitStyle.height).toBeGreaterThanOrEqual(44);

    // Long press starts -> locks scroll & tabs, shows overlay popup
    renderer.act(() => {
      handlers.onStart?.();
    });
    expect(lock).toHaveBeenCalledWith(true);
    expect(scrollLock).toHaveBeenCalledWith(true);
    const popup = tree.root.findByProps({ testID: 'height-drag-popup' });
    expect(collectText(popup)).toContain('165');
    expect(collectText(popup)).toContain('cm');

    // Drag up (-20px => +5 cm => 170 cm) with same finger
    renderer.act(() => {
      handlers.onUpdate?.({ translationX: 0, translationY: -20 });
    });
    expect(collectText(tree.root.findByProps({ testID: 'height-drag-popup' }))).toContain('170');
    expect(ruler().props.accessibilityValue.now).toBe(170);
    expect(commit).not.toHaveBeenCalled();

    // Release -> single commit & overlay cleaned up
    renderer.act(() => {
      handlers.onEnd?.({ translationX: 0, translationY: -20 }, true);
      handlers.onFinalize?.({ translationX: 0, translationY: -20 }, true);
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(170);
    expect(tree.root.findAllByProps({ testID: 'height-drag-overlay' })).toHaveLength(0);
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(scrollLock).toHaveBeenLastCalledWith(false);
  });

  it('cleans up height overlay, unlocks scroll, and avoids default DB write when cancelled or app backgrounds', () => {
    let appStateListener: ((state: string) => void) | undefined;
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener as (state: string) => void;
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    try {
      mountHeight(null);
      const handlers = getGestureHandlers(tree);
      renderer.act(() => {
        handlers.onStart?.();
        handlers.onUpdate?.({ translationX: 0, translationY: -12 });
      });
      expect(tree.root.findAllByProps({ testID: 'height-drag-overlay' }).length).toBeGreaterThan(0);

      // App goes to background -> overlay closes, locks released, no DB write
      renderer.act(() => {
        appStateListener?.('background');
      });
      expect(tree.root.findAllByProps({ testID: 'height-drag-overlay' })).toHaveLength(0);
      expect(lock).toHaveBeenLastCalledWith(false);
      expect(scrollLock).toHaveBeenLastCalledWith(false);
      expect(commit).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

it('each SVG region opens its anatomical metric on single tap rather than a neighboring region', () => {
  const select = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => {
    tree = renderer.create(<BodyFigure onSelect={select} />);
  });
  const armLine = () => tree.root.find(node => node.props.fill === 'none' && node.props.d?.includes('244 110H334'));
  const connector = armLine();
  expect(connector.props.strokeWidth).toBe(1);
  renderer.act(() => tree.update(<BodyFigure onSelect={select} selectedCode="ARM_CIRCUMFERENCE" />));
  expect(armLine().props.strokeWidth).toBe(2);
  expect(armLine().props.stroke).toBe('#7055DB');
  renderer.act(() => tree.update(<BodyFigure onSelect={select} />));
  // At y=123 the right upper arm spans approximately x=214..235 in the 340×470 viewBox.
  expect(connector.props.d).toContain('M226 123 244 110H334');
  expect(bodyMetrics.find(field => field.label === 'Vòng tay')?.code).toBe('ARM_CIRCUMFERENCE');
  expect(bodyMetrics.find(field => field.label === 'Cẳng tay')?.code).toBe('FOREARM_CIRCUMFERENCE');
  const expected = [
    ['M153 85', 'CHEST_CIRCUMFERENCE'],
    ['M136 148', 'WAIST_CIRCUMFERENCE'],
    ['M144 195', 'HIP_CIRCUMFERENCE'],
    ['M126 91', 'ARM_CIRCUMFERENCE'],
    ['M214 91', 'ARM_CIRCUMFERENCE'],
    ['m100 148', 'FOREARM_CIRCUMFERENCE'],
    ['m240 148', 'FOREARM_CIRCUMFERENCE'],
    ['m135 230', 'THIGH_CIRCUMFERENCE'],
    ['m205 230', 'THIGH_CIRCUMFERENCE'],
    ['M135 342', 'CALF_CIRCUMFERENCE'],
    ['M186 342', 'CALF_CIRCUMFERENCE'],
  ];
  for (const [prefix, code] of expected) {
    const region = tree.root.findAll(
      node => typeof node.props.d === 'string' && node.props.d.startsWith(prefix) && typeof node.props.onPress === 'function',
    )[0];
    renderer.act(() => region.props.onPressIn());
    const activeRegions = tree.root.findAll(node => /^url\(#body-surface-[\w-]+-active\)$/.test(node.props.fill));
    expect(activeRegions.length).toBeGreaterThanOrEqual(1);
    renderer.act(() => region.props.onPress());
    expect(select).toHaveBeenLastCalledWith(code);
  }
  // Bilateral highlight: selecting CALF_CIRCUMFERENCE highlights both left & right calves; closing restores explicit base gradient (never undefined/black)
  renderer.act(() => tree.update(<BodyFigure onSelect={select} selectedCode="CALF_CIRCUMFERENCE" />));
  expect(tree.root.findAll(node => /^url\(#body-surface-[\w-]+-active\)$/.test(node.props.fill))).toHaveLength(2);
  renderer.act(() => tree.update(<BodyFigure onSelect={select} selectedCode={null} />));
  expect(tree.root.findAll(node => /^url\(#body-surface-[\w-]+-active\)$/.test(node.props.fill))).toHaveLength(0);
  expect(tree.root.findAll(node => typeof node.props.d === 'string' && /^url\(#body-surface-\w+\)$/.test(node.props.fill))).toHaveLength(11);
  expect(tree.root.findAll(node => typeof node.props.d === 'string' && node.props.fill === undefined && node.props.onPress)).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('distinguishes a missing body reading from zero and preserves decimal commas', () => {
  expect(bodyValueLabel(null)).toBe('—');
  expect(bodyValueLabel(0)).toBe('0');
  expect(bodyValueLabel(33.5)).toBe('33,5');
});

it('Web SVG uses pointer single taps and cancels movement/leave without firing during scroll', () => {
  const platform = Platform.OS;
  Platform.OS = 'web';
  const select = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  try {
    renderer.act(() => {
      tree = renderer.create(<BodyFigure onSelect={select} />);
    });
    const region = tree.root.findAll(node => node.props.d?.startsWith('M136 148') && typeof node.props.onPointerDown === 'function')[0];
    expect(region.props.onPress).toBeUndefined();
    expect(region.props.onLongPress).toBeUndefined();
    const down = { isPrimary: true, button: 0, clientX: 100, clientY: 100 };
    renderer.act(() => {
      region.props.onPointerDown(down);
    });
    expect(tree.root.findAll(node => /^url\(#body-surface-[\w-]+-active\)$/.test(node.props.fill))).toHaveLength(1);
    renderer.act(() => {
      region.props.onPointerMove({ clientX: 100, clientY: 120 });
      region.props.onPointerUp();
    });
    expect(tree.root.findAll(node => /^url\(#body-surface-[\w-]+-active\)$/.test(node.props.fill))).toHaveLength(0);
    renderer.act(() => {
      region.props.onPointerDown(down);
      region.props.onPointerCancel();
      region.props.onPointerUp();
    });
    expect(select).not.toHaveBeenCalled();
    renderer.act(() => {
      region.props.onPointerDown(down);
      region.props.onPointerUp();
    });
    expect(select).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledWith('WAIST_CIRCUMFERENCE');
  } finally {
    renderer.act(() => tree?.unmount());
    Platform.OS = platform;
  }
});

it.each([175, 103.6, 70.3, null])('publishes the displayed Web value without an invented unknown (%s)', value => {
  const previous = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  let tree!: renderer.ReactTestRenderer;
  try {
    renderer.act(() => {
      tree = renderer.create(
        <MetricRuler
          label="Metric"
          value={value}
          min={20}
          max={500}
          disabled={false}
          isCurrent={() => true}
          onPreviewLock={jest.fn()}
          onManual={jest.fn()}
          onCommit={jest.fn()}
        />,
      );
    });
    const ruler = tree.root.findByProps({ testID: 'weight-ruler' });
    expect(ruler.props['aria-valuenow']).toBe(value ?? undefined);
    if (value === null) expect(ruler.props.accessibilityRole).toBe('text');
    else expect(ruler.props['aria-valuetext']).toBe(String(value).replace('.', ',') + ' kg');
  } finally {
    renderer.act(() => tree?.unmount());
    Object.defineProperty(Platform, 'OS', { configurable: true, value: previous });
  }
});

it('Web keyboard uses fractional steps and rejects retained actions after the session changes', () => {
  const previous = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  let current = true;
  const commit = jest.fn();
  const manual = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  try {
    renderer.act(() => {
      tree = renderer.create(
        <MetricRuler
          label="Cân nặng"
          value={70.3}
          min={20}
          max={500}
          disabled={false}
          isCurrent={() => current}
          onPreviewLock={jest.fn()}
          onManual={manual}
          onCommit={commit}
        />,
      );
    });
    const key = tree.root.findByProps({ testID: 'weight-ruler' }).props.onKeyDown;
    renderer.act(() => key({ nativeEvent: { key: 'ArrowRight' }, preventDefault: jest.fn() }));
    expect(commit).toHaveBeenLastCalledWith(70.4);
    renderer.act(() => key({ nativeEvent: { key: 'Enter' }, preventDefault: jest.fn() }));
    expect(manual).toHaveBeenCalledTimes(1);
    current = false;
    renderer.act(() => key({ nativeEvent: { key: 'ArrowRight' }, preventDefault: jest.fn() }));
    expect(commit).toHaveBeenCalledTimes(1);
  } finally {
    renderer.act(() => tree.unmount());
    Object.defineProperty(Platform, 'OS', { configurable: true, value: previous });
  }
});
