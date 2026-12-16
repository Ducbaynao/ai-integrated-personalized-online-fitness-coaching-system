import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SocialQrLink() {
  const { code, v } = useLocalSearchParams<{ code?: string; v?: string }>();
  const valid = v === '1' && typeof code === 'string' && /^[0-9a-f]{48}$/.test(code);
  return <Redirect href={{ pathname: '/(app)/(tabs)/messages', params: {
    qr: '1', code: valid ? code : 'invalid',
  }} as never} />;
}
