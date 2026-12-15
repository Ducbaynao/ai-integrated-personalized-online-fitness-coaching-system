import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function LegacyQr() {
  const { c, v } = useLocalSearchParams<{ c?: string; v?: string }>();
  return <Redirect href={{pathname: '/(app)/(tabs)/messages', params: {
    qr: '1', ...(c ? {code: v === '1' && /^[A-Za-z0-9_-]{32}$/.test(c) ? c : 'invalid'} : {}),
  }} as never} />;
}
