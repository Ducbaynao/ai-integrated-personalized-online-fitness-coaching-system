import { request } from '@/services/apiClient';
import {
  CorrectMeasurementRequest,
  Measurement,
  MeasurementPageResponse,
  MetricDefinition,
  RecordMeasurementRequest,
} from '@/types/measurement';

export const measurementApi = {
  /**
   * List all active metric definitions with canonical units and bounds.
   */
  async getMetricDefinitions(scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }): Promise<MetricDefinition[]> {
    return request<MetricDefinition[]>('/metrics', {
      method: 'GET',
      requiresAuth: true,
      ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue } : {}),
    });
  },

  /**
   * Query paginated measurement time series with optional metric, date range, and sorting.
   */
  async getMeasurements(params?: {
    studentId?: string;
    metricCode?: string;
    from?: string;
    to?: string;
    fromDate?: string;
    toDate?: string;
    timezone?: string;
    page?: number;
    size?: number;
    sort?: 'asc' | 'desc';
  }, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }): Promise<MeasurementPageResponse> {
    const query = new URLSearchParams();
    if (params?.studentId) query.set('studentId', params.studentId);
    if (params?.metricCode) query.set('metricCode', params.metricCode);
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    if (params?.fromDate) query.set('fromDate', params.fromDate);
    if (params?.toDate) query.set('toDate', params.toDate);
    if (params?.timezone) query.set('timezone', params.timezone);
    if (params?.page !== undefined) query.set('page', params.page.toString());
    if (params?.size !== undefined) query.set('size', params.size.toString());
    if (params?.sort) query.set('sort', params.sort);

    const queryString = query.toString();
    const path = queryString ? `/measurements?${queryString}` : '/measurements';
    return request<MeasurementPageResponse>(path, {
      method: 'GET',
      requiresAuth: true,
      ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue } : {}),
    });
  },

  /**
   * Fetch a single measurement by ID.
   */
  async getMeasurementById(id: string): Promise<Measurement> {
    return request<Measurement>(`/measurements/${id}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  /**
   * Record a new body measurement.
   */
  async recordMeasurement(data: RecordMeasurementRequest, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }): Promise<Measurement> {
    return request<Measurement>('/measurements', {
      method: 'POST',
      requiresAuth: true,
      body: data,
      ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue, retryOn401: false } : {}),
    });
  },

  /**
   * Correct an erroneous measurement preserving history and audit.
   */
  async correctMeasurement(id: string, data: CorrectMeasurementRequest, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }): Promise<Measurement> {
    return request<Measurement>(`/measurements/${id}/correction`, {
      method: 'POST',
      requiresAuth: true,
      body: data,
      ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue, retryOn401: false } : {}),
    });
  },

  /**
   * Reject/delete a single active measurement while preserving audit and history.
   */
  async deleteMeasurement(id: string, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }): Promise<Measurement> {
    return request<Measurement>(`/measurements/${id}`, {
      method: 'DELETE',
      requiresAuth: true,
      ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue, retryOn401: false } : {}),
    });
  },
};
