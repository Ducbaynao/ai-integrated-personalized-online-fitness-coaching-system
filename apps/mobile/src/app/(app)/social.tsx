import { socialQrIntent } from '@/features/coaching/pendingQrIntent';
import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SocialQrLink() {
  const { code, v } = useLocalSearchParams<{ code?: string; v?: string }>();
  const valid = socialQrIntent(v, code);
  return <Redirect href={{ pathname: '/(app)/(tabs)/messages', params: {
    qr: '1', code: valid?.publicCode ?? 'invalid',
  }} as never} />;
}
