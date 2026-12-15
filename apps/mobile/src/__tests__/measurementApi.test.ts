import { measurementApi } from '@/services/measurementApi';
import { progressDashboardApi } from '@/services/progressDashboardApi';
import { request } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({
  request: jest.fn(),
}));

describe('measurementApi and progressDashboardApi', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('measurementApi.getMetricDefinitions', () => {
    it('sends GET request to /metrics with requiresAuth', async () => {
      (request as jest.Mock).mockResolvedValueOnce([{ id: 1, code: 'WEIGHT', name: 'Cân nặng' }]);

      const result = await measurementApi.getMetricDefinitions();
      expect(request).toHaveBeenCalledWith('/metrics', {
        method: 'GET',
        requiresAuth: true,
      });
      expect(result).toHaveLength(1);
      expect(result[0].code).toBe('WEIGHT');
    });
  });

  describe('measurementApi.getMeasurements', () => {
    it('sends GET request without query params when none provided', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ items: [], total: 0 });

      await measurementApi.getMeasurements();
      expect(request).toHaveBeenCalledWith('/measurements', {
        method: 'GET',
        requiresAuth: true,
      });
    });

    it('uses the backend local-date and timezone parameters for diary charts', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ content: [], hasMore: false });
      await measurementApi.getMeasurements({ metricCode: 'WEIGHT', fromDate: '0001-01-01',
        toDate: '2026-11-29', timezone: 'Asia/Ho_Chi_Minh', page: 1, size: 100, sort: 'desc' });
      const path = (request as jest.Mock).mock.calls[0][0];
      const query = new URLSearchParams(path.split('?')[1]);
      expect(query.get('fromDate')).toBe('0001-01-01');
      expect(query.get('toDate')).toBe('2026-11-29');
      expect(query.get('timezone')).toBe('Asia/Ho_Chi_Minh');
      expect(query.has('from')).toBe(false);
      expect(query.has('to')).toBe(false);
    });

    it('serializes all query parameters correctly', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ items: [], total: 0 });

      await measurementApi.getMeasurements({
        studentId: '11111111-1111-1111-1111-111111111111',
        metricCode: 'CHEST',
        from: '2026-01-01T00:00:00Z',
        to: '2026-02-01T00:00:00Z',
        page: 0,
        size: 20,
        sort: 'desc',
      });

      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(
          /^\/measurements\?studentId=11111111-1111-1111-1111-111111111111&metricCode=CHEST&from=2026-01-01T00%3A00%3A00Z&to=2026-02-01T00%3A00%3A00Z&page=0&size=20&sort=desc$/
        ),
        { method: 'GET', requiresAuth: true }
      );
    });
  });

  describe('measurementApi.getMeasurementById', () => {
    it('sends GET request to /measurements/{id}', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ id: 'm-1', numericValue: 72.5 });

      const res = await measurementApi.getMeasurementById('m-1');
      expect(request).toHaveBeenCalledWith('/measurements/m-1', {
        method: 'GET',
        requiresAuth: true,
      });
      expect(res.numericValue).toBe(72.5);
    });
  });

  describe('measurementApi.recordMeasurement', () => {
    it('sends POST request to /measurements with body', async () => {
      const payload = {
        metricCode: 'WEIGHT',
        numericValue: 70.5,
        unitCode: 'KG',
        measuredAt: '2026-11-08T08:00:00Z',
      };
      (request as jest.Mock).mockResolvedValueOnce({ id: 'm-2', ...payload });

      const res = await measurementApi.recordMeasurement(payload);
      expect(request).toHaveBeenCalledWith('/measurements', {
        method: 'POST',
        requiresAuth: true,
        body: payload,
      });
      expect(res.id).toBe('m-2');
    });
  });

  describe('measurementApi.correctMeasurement', () => {
    it('sends POST request to /measurements/{id}/correction with reason and updated fields', async () => {
      const correction = {
        numericValue: 71.0,
        reason: 'Nhập sai cân nặng buổi sáng',
      };
      (request as jest.Mock).mockResolvedValueOnce({ id: 'm-3', numericValue: 71.0 });

      const res = await measurementApi.correctMeasurement('m-2', correction);
      expect(request).toHaveBeenCalledWith('/measurements/m-2/correction', {
        method: 'POST',
        requiresAuth: true,
        body: correction,
      });
      expect(res.numericValue).toBe(71.0);
    });
  });

  describe('progressDashboardApi.getSummary', () => {
    it('sends GET request to /progress/summary without query when none passed', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ scope: 'LIFETIME' });

      const res = await progressDashboardApi.getSummary();
      expect(request).toHaveBeenCalledWith('/progress/summary?scope=LIFETIME', {
        method: 'GET',
        requiresAuth: true,
      });
      expect(res.scope).toBe('LIFETIME');
    });

    it('serializes studentId, scope, and date range', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ scope: 'LIFETIME' });

      await progressDashboardApi.getSummary({
        studentId: '11111111-1111-1111-1111-111111111111',
        scope: 'LIFETIME',
        fromDate: '2026-01-01',
        toDate: '2026-03-01',
      });

      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(
          /^\/progress\/summary\?studentId=11111111-1111-1111-1111-111111111111&scope=LIFETIME&fromDate=2026-01-01&toDate=2026-03-01$/
        ),
        { method: 'GET', requiresAuth: true }
      );
    });
  });
});
