import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { MeasurementsScreen } from '@/features/measurements/MeasurementsScreen';

export default function StudentMeasurementsRoute() {
  const params = useLocalSearchParams<{ metricCode?: string; lockedMetric?: string }>();
  const metricCode = typeof params.metricCode === 'string' ? params.metricCode : undefined;
  const metricLocked = params.lockedMetric === '1' && Boolean(metricCode?.trim());
  return <MeasurementsScreen initialMetricCode={metricCode} metricLocked={metricLocked} />;
}
