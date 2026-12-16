import { expectTimeDisplay, TIME_BOUNDARY, VIETNAM_MOMENT } from '@/test-utils/timeDisplayRegression';
import React from 'react';
import { FlatList, StyleSheet } from 'react-native';
import renderer from 'react-test-renderer';
import { MeasurementsScreen } from '@/features/measurements/MeasurementsScreen';
import { measurementApi } from '@/services/measurementApi';
import { Measurement, MetricDefinition } from '@/types/measurement';

jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'student-1',timezone:'Asia/Ho_Chi_Minh'}})}));

jest.mock('@/services/measurementApi', () => ({
  measurementApi: {
    getMetricDefinitions: jest.fn(),
    getMeasurements: jest.fn(),
    recordMeasurement: jest.fn(),
    correctMeasurement: jest.fn(),
  },
}));

describe('MeasurementsScreen', () => {
  const sampleMetrics: MetricDefinition[] = [
    {
      id: 1,
      code: 'WEIGHT',
      displayName: 'Cân nặng',
      valueType: 'NUMERIC',
      defaultUnitCode: 'KG',
      defaultUnitSymbol: 'kg',
      validMin: 30,
      validMax: 300,
      isActive: true,
    },
    {
      id: 2,
      code: 'WAIST',
      displayName: 'Vòng eo',
      valueType: 'NUMERIC',
      defaultUnitCode: 'CM',
      defaultUnitSymbol: 'cm',
      validMin: 40,
      validMax: 200,
      isActive: true,
    },
  ];

  const sampleMeasurements: Measurement[] = [
    {
      id: 'm-1',
      studentId: 'student-1',
      metricDefinitionId: 1,
      metricCode: 'WEIGHT',
      metricDisplayName: 'Cân nặng',
      numericValue: 72.5,
      unitCode: 'KG',
      unitSymbol: 'kg',
      measuredAt: '2026-11-08T07:00:00Z',
      enteredBy: 'student-1',
      validationStatus: 'VALID',
      createdAt: '2026-11-08T07:00:00Z',
    },
    {
      id: 'm-2',
      studentId: 'student-1',
      metricDefinitionId: 1,
      metricCode: 'WEIGHT',
      metricDisplayName: 'Cân nặng',
      numericValue: 95.0,
      unitCode: 'KG',
      unitSymbol: 'kg',
      measuredAt: '2026-11-07T07:00:00Z',
      enteredBy: 'student-1',
      validationStatus: 'SUSPECT',
      notes: 'Giá trị tăng bất thường',
      createdAt: '2026-11-07T07:00:00Z',
    },
  ];

  beforeEach(() => {
    jest.resetAllMocks();
  });

  const settle = async () => {
    await renderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  };

  it('renders loading state initially and then displays measurement list', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValueOnce(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({
      content: sampleMeasurements,
      totalElements: 2,
    });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" />);
    });

    // Loading should be visible before promises settle
    expect(tree.root.findByProps({ testID: 'measurements-loading' })).toBeDefined();

    await settle();

    // After settle, items should be rendered
    const item1 = tree.root.findByProps({ testID: 'measurement-item-m-1' });
    const item2 = tree.root.findByProps({ testID: 'measurement-item-m-2' });
    expect(item1).toBeDefined();
    expect(item2).toBeDefined();
  });

  it('separates time and expandable Vietnamese notes without reserving a blank note', async () => {
    const notes = 'DEMO · Cân sau khi thức dậy, trước bữa sáng. Tôi sẽ đo lại vào cùng thời điểm tuần sau.';
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({
      content: [sampleMeasurements[0], { ...sampleMeasurements[1], notes }], totalElements: 2,
    });
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => { tree = renderer.create(<MeasurementsScreen studentId="student-1" />); });
    await settle();
    const meta = (id: string) => tree.root.findByProps({testID: 'measurement-item-' + id})
      .findByProps({children: '14:00'}).parent!;
    expect(meta('m-1').findAllByProps({accessibilityRole: 'button'})).toHaveLength(0);
    const row = meta('m-2');
    expect(StyleSheet.flatten(row.props.style).columnGap).toBe(8);
    const note = () => row.findByProps({children: notes});
    const toggle = () => renderer.act(() => row.findByProps({accessibilityRole: 'button'}).props.onPress());
    expect(note().props.numberOfLines).toBe(1);
    toggle();
    expect(note().props.numberOfLines).toBeUndefined();
    expect(tree.root.findByProps({testID: 'measurement-item-m-2'}).findByProps({children: '95 kg'})).toBeDefined();
    toggle();
    expect(note().props.numberOfLines).toBe(1);
    renderer.act(() => tree.unmount());
  });

  it('P7-016: labels units by metric — bare BMI, "điểm" for other SCORE, neutral COUNT', async () => {
    const base = sampleMeasurements[0];
    const rows: Measurement[] = [
      { ...base, id: 'bmi', metricCode: 'BMI', metricDisplayName: 'Body Mass Index', numericValue: 24.5, unitCode: 'SCORE', unitSymbol: 'score' },
      { ...base, id: 'vf', metricCode: 'VISCERAL_FAT', metricDisplayName: 'Visceral Fat', numericValue: 9, unitCode: 'SCORE', unitSymbol: 'score' },
      { ...base, id: 'hr', metricCode: 'RESTING_HEART_RATE', metricDisplayName: 'Resting Heart Rate', numericValue: 62, unitCode: 'COUNT', unitSymbol: 'count' },
      { ...base, id: 'cx', metricCode: 'CUSTOM_STEPS', metricDisplayName: 'Bước chân', numericValue: 7, unitCode: 'COUNT', unitSymbol: 'count' },
    ];
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValueOnce(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: rows, totalElements: rows.length });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" />);
    });
    await settle();

    const flat = (c: any): string =>
      Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '';
    const itemTexts = (id: string) =>
      tree.root
        .findByProps({ testID: `measurement-item-${id}` })
        .findAll((n) => typeof n.type === 'string')
        .map((n) => flat(n.props.children));

    expect(itemTexts('bmi')).toContain('24,5');
    expect(itemTexts('bmi').join(' ')).not.toMatch(/điểm|score/);
    expect(itemTexts('vf')).toContain('9 điểm');
    expect(itemTexts('hr')).toContain('62');
    expect(itemTexts('hr').join(' ')).not.toMatch(/nhịp|phút|lần|count/);
    expect(itemTexts('cx')).toContain('7');
    expect(itemTexts('cx').join(' ')).not.toMatch(/lần|count/);
    // custom metric name is kept as provided
    expect(itemTexts('cx')).toContain('Bước chân');
  });

  it('renders empty state when measurement content is empty', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValueOnce(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({
      content: [],
      totalElements: 0,
    });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" />);
    });

    await settle();

    const emptyBox = tree.root.findByProps({ testID: 'measurements-empty' });
    expect(emptyBox).toBeDefined();
    expect(JSON.stringify(tree.toJSON())).toContain('cơ thể của bạn');
  });

  it('keeps empty and revoked student measurements separate from personal data', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: [] }).mockRejectedValueOnce({ status: 403 });
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => { tree = renderer.create(<MeasurementsScreen relationshipId="r" studentId="one" readOnly />); });
    await settle();
    expect(JSON.stringify(tree.toJSON())).toContain('Học viên chưa cập nhật số đo.');
    renderer.act(() => tree.update(<MeasurementsScreen relationshipId="s" studentId="two" readOnly />));
    await settle();
    expect(JSON.stringify(tree.toJSON())).toContain('không còn quyền');
    renderer.act(() => tree.update(<MeasurementsScreen relationshipId="s" readOnly />));
    expect(JSON.stringify(tree.toJSON())).toContain('Không xác định được học viên');
    expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(2);
    renderer.act(() => tree.unmount());
  });

  it('renders error state and handles retry', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockRejectedValueOnce(new Error('Network connection failed'));
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: [], totalElements: 0 });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" />);
    });

    await settle();

    const errorView = tree.root.findByProps({ testID: 'measurements-error' });
    expect(errorView).toBeDefined();

    // Now mock success for retry
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValueOnce(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({
      content: sampleMeasurements,
      totalElements: 2,
    });

    const retryBtn = tree.root.findByProps({ testID: 'measurements-retry-btn' });
    await renderer.act(async () => {
      retryBtn.props.onPress();
    });

    await settle();

    expect(tree.root.findByProps({ testID: 'measurement-item-m-1' })).toBeDefined();
  });

  it('filters measurements when selecting a metric chip', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({
      content: sampleMeasurements,
      totalElements: 2,
    });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" />);
    });

    await settle();

    const waistFilterChip = tree.root.findByProps({ testID: 'filter-WAIST' });
    await renderer.act(async () => {
      waistFilterChip.props.onPress();
    });

    await settle();

    expect(measurementApi.getMeasurements).toHaveBeenCalledWith(
      expect.objectContaining({
        studentId: 'student-1',
        metricCode: 'WAIST',
      }), expect.objectContaining({ shouldContinue: expect.any(Function) })
    );
  });

  it('hides add and correct buttons when in readOnly mode', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValueOnce(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({
      content: sampleMeasurements,
      totalElements: 2,
    });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MeasurementsScreen studentId="student-1" readOnly={true} />);
    });

    await settle();

    // Add button should not exist
    const addBtns = tree.root.findAllByProps({ testID: 'add-measurement-btn' });
    expect(addBtns).toHaveLength(0);

    // Correct buttons should not exist
    const correctBtns = tree.root.findAllByProps({ testID: 'btn-correct-m-1' });
    expect(correctBtns).toHaveLength(0);
  });
  it('ignores the previous filter response and keeps newer rows', async () => {
    let finishOld!: (value: unknown) => void;
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: sampleMeasurements, hasMore: false })
      .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce({ content: [{ ...sampleMeasurements[0], id: 'waist', metricCode: 'WAIST' }], hasMore: false });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen studentId="student-1" />); });
    renderer.act(() => tree.root.findByType(FlatList).props.refreshControl.props.onRefresh());
    await renderer.act(async () => tree.root.findByProps({ testID: 'filter-WAIST' }).props.onPress());
    await renderer.act(async () => finishOld({ content: sampleMeasurements, hasMore: true }));
    expect(tree.root.findByProps({ testID: 'measurement-item-waist' })).toBeDefined();
    expect(tree.root.findAllByProps({ testID: 'measurement-item-m-1' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });
  const corrected: Measurement = { ...sampleMeasurements[0], id: 'old', validationStatus: 'SUPERSEDED', supersededById: 'm-1' };
  const deleted: Measurement = { ...corrected, id: 'removed', validationStatus: 'REJECTED', supersededById: null };
  const toggleHistory = (tree: renderer.ReactTestRenderer) => renderer.act(async () => {
    tree.root.findByProps({ accessibilityLabel: 'Hiện số đo đã sửa' }).props.onPress();
  });
  const ids = (tree: renderer.ReactTestRenderer) => tree.root.findByType(FlatList).props.data.map((row: Measurement) => row.id);

  it('shows both independent readings and warnings, but only reveals corrected rows on request', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({
      content: [deleted, corrected, { ...corrected, validationStatus: 'VALID', id: 'linked' },
        sampleMeasurements[0], { ...sampleMeasurements[0], id: 'same' }, sampleMeasurements[1]],
    });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen initialMetricCode="WEIGHT" metricLocked />); });
    expect(ids(tree)).toEqual(['m-1', 'same', 'm-2']);
    const checked = () => tree.root.findByProps({ accessibilityLabel: 'Hiện số đo đã sửa' }).props['aria-checked'];
    expect(checked()).toBe(false);
    expect(tree.root.findByProps({ children: 'Cần kiểm tra (Nghi ngờ)' })).toBeDefined();
    await toggleHistory(tree);
    expect(checked()).toBe(true);
    expect(ids(tree)).toEqual(['old', 'linked', 'm-1', 'same', 'm-2']);
    expect(tree.root.findAllByProps({ testID: 'btn-correct-old' })).toHaveLength(0);
    await toggleHistory(tree);
    expect(checked()).toBe(false);
    expect(ids(tree)).toEqual(['m-1', 'same', 'm-2']);
    renderer.act(() => tree.unmount());
  });

  it('skips hidden pages before and between visible readings and groups only visible dates', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    const pages = [[corrected], [deleted], [sampleMeasurements[0]], [corrected], [deleted], [sampleMeasurements[1]]];
    (measurementApi.getMeasurements as jest.Mock).mockImplementation(async ({ page }) => ({
      content: pages[page], hasMore: page < pages.length - 1,
    }));
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen readOnly />); });
    expect(ids(tree)).toEqual(['m-1']);
    await renderer.act(async () => tree.root.findByProps({ label: 'Xem số đo cũ hơn' }).props.onPress());
    expect(ids(tree)).toEqual(['m-1', 'm-2']);
    expect(tree.root.findAllByProps({ label: 'Xem số đo cũ hơn' })).toHaveLength(0);
    expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(6);
    renderer.act(() => tree.unmount());
  });

  it('keeps an empty journal reversible without exposing deleted records or enabling correction', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [deleted, corrected] });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen />); });
    expect(tree.root.findByProps({ testID: 'measurements-empty' })).toBeDefined();
    await toggleHistory(tree);
    expect(ids(tree)).toEqual(['old']);
    expect(tree.root.findAllByProps({ testID: 'btn-correct-old' })).toHaveLength(0);
    await toggleHistory(tree);
    expect(tree.root.findByProps({ testID: 'measurements-empty' })).toBeDefined();
    renderer.act(() => tree.unmount());
  });

  it('stops an old hidden-page traversal on a new relationship', async () => {
    let finish!: (page: object) => void;
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock)
      .mockResolvedValueOnce({ content: [deleted], hasMore: true })
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ content: [sampleMeasurements[1]] });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen studentId="student-1" relationshipId="first" />); });
    await renderer.act(async () => tree.update(<MeasurementsScreen studentId="student-1" relationshipId="second" />));
    await renderer.act(async () => finish({ content: [corrected], hasMore: true }));
    expect(ids(tree)).toEqual(['m-2']);
    expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(3);
    renderer.act(() => tree.unmount());
  });

  it('drops late corrected rows when the switch is turned off before the response', async () => {
    let finish!: (page: object) => void;
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock)
      .mockResolvedValueOnce({ content: sampleMeasurements })
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ content: [sampleMeasurements[0]] });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen />); });
    await toggleHistory(tree);
    await toggleHistory(tree);
    await renderer.act(async () => finish({ content: [corrected], hasMore: true }));
    expect(ids(tree)).toEqual(['m-1']);
    expect(tree.root.findAllByProps({ label: 'Xem số đo cũ hơn' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('keeps the December weight groups across a page boundary and never groups hidden-only dates', async () => {
    const row = (day: string, kg: number, id = day) => ({
      ...sampleMeasurements[0], id, measuredAt: `2026-12-${day}T00:00:00Z`, numericValue: kg,
    });
    const old = Array.from({ length: 39 }, (_, i) => ({
      ...corrected, id: 'old-' + i, measuredAt: '2026-12-12T09:00:00Z', numericValue: 206.6,
    }));
    const pages = [[{ ...deleted, measuredAt: '2026-12-13T09:00:00Z' }, ...old, row('12', 76.6)],
      ['09','08','07','06'].map(day => row(day, 76.5))];
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockImplementation(async ({ page }) => ({
      content: pages[page], hasMore: page === 0,
    }));
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen initialMetricCode="WEIGHT" metricLocked />); });
    expect(ids(tree)).toEqual(['12']);
    expect(tree.root.findByProps({ children: '76,6 kg' })).toBeDefined();
    expect(tree.root.findAllByProps({ children: '13 thg 12, 2026' })).toHaveLength(0);
    expect(tree.root.findByProps({ children: '12 thg 12, 2026' })).toBeDefined();
    await renderer.act(async () => tree.root.findByProps({ label: 'Xem số đo cũ hơn' }).props.onPress());
    expect(ids(tree)).toEqual(['12','09','08','07','06']);
    await toggleHistory(tree);
    expect(ids(tree)).toHaveLength(40);
    await toggleHistory(tree);
    expect(ids(tree)).toEqual(['12']);
    renderer.act(() => tree.unmount());
  });

  it('retains both current weights and the current hip reading in the combined journal', async () => {
    const weight = { ...sampleMeasurements[0], numericValue: 68.1, measuredAt: '2026-12-15T04:00:00Z' };
    const hip = { ...weight, id: 'hip', metricCode: 'HIP_CIRCUMFERENCE', unitCode: 'CM', unitSymbol: 'cm', numericValue: 94 };
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [
      weight, { ...weight, id: 'second', measuredAt: '2026-12-15T01:00:00Z' },
      hip, { ...hip, id: 'hip-old', numericValue: 30, validationStatus: 'SUPERSEDED' },
      { ...weight, id: 'prior', numericValue: 68, measuredAt: '2026-12-14T01:00:00Z' },
    ] });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen />); });
    expect(ids(tree)).toEqual(['m-1', 'second', 'hip', 'prior']);
    expect(tree.root.findByProps({ children: '94 cm' })).toBeDefined();
    expect(tree.root.findAllByProps({ children: '30 cm' })).toHaveLength(0);
    await toggleHistory(tree);
    expect(tree.root.findByProps({ children: '30 cm' })).toBeDefined();
    expect(tree.root.findAllByProps({ testID: 'btn-correct-hip-old' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('pages through older history without replacing newer readings', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: [sampleMeasurements[0]], hasMore: true })
      .mockResolvedValueOnce({ content: [sampleMeasurements[1]], hasMore: false });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen studentId="student-1" />); });
    await renderer.act(async () => tree.root.findByProps({ label: 'Xem số đo cũ hơn' }).props.onPress());
    expect(measurementApi.getMeasurements).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sort: 'desc' }), expect.objectContaining({ shouldContinue: expect.any(Function) }));
    expect(tree.root.findByProps({ testID: 'measurement-item-m-1' })).toBeDefined();
    expect(tree.root.findByProps({ testID: 'measurement-item-m-2' })).toBeDefined();
    renderer.act(() => tree.unmount());
  });
  it('conceals previously loaded readings when the next page denies access', async () => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValueOnce({ content: [sampleMeasurements[0]], hasMore: true })
      .mockRejectedValueOnce({ status: 403, message: 'private server diagnostic' });
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen studentId="student-1" readOnly />); });
    expect(tree.root.findByProps({ testID: 'measurement-item-m-1' })).toBeDefined();
    await renderer.act(async () => tree.root.findByProps({ label: 'Xem số đo cũ hơn' }).props.onPress());
    expect(tree.root.findAllByProps({ testID: 'measurement-item-m-1' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'measurements-error' })).toBeDefined();
    expect(JSON.stringify(tree.toJSON())).not.toContain('private server diagnostic');
    renderer.act(() => tree.unmount());
  });
  it.each([TIME_BOUNDARY, null, '2026-11-26T16:59:00Z', '', 'not-a-date', '2026-11-27', '2026-11-27T08:00:00'])('time display: measurement list and correction agree for %s', async (measuredAt) => {
    (measurementApi.getMetricDefinitions as jest.Mock).mockResolvedValue(sampleMetrics);
    (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [{ ...sampleMeasurements[0], measuredAt }] });
    const expected = measuredAt === TIME_BOUNDARY ? VIETNAM_MOMENT : measuredAt === '2026-11-26T16:59:00Z' ? '23:59 26 thg 11, 2026' : 'Chưa rõ thời điểm';
    await expectTimeDisplay(async () => {
      let tree!: renderer.ReactTestRenderer;
      await renderer.act(async () => { tree = renderer.create(<MeasurementsScreen studentId="student-1" />); });
      const row = tree.root.findByProps({testID:'measurement-item-m-1'});
      const clock = expected.match(/\d{2}:\d{2}/)?.[0];
      const date = expected.replace(/\d{2}:\d{2},?/, '').trim();
      expect(row.findAll(node => node.type as unknown === 'Text').map(node => node.children.join(''))).toContain(clock ?? expected);
      if (clock) expect(tree.root.findAll(node => node.type as unknown === 'Text').map(node => node.children.join(''))).toContain(date);
      await renderer.act(async () => { tree.root.findByProps({ testID: 'btn-correct-m-1' }).props.onPress(); });
      return tree;
    }, [`Thời điểm đo: ${expected}`]);
  });
});
