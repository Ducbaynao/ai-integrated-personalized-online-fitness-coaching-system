import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';

import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';

/** A fixed-height slot avoids moving the reader when fetch/retry state changes. */
export function OlderMessagesStatus({ loading, error, retry, disabled, errorLabel = 'Chưa tải được tin nhắn trước', retryLabel = 'Thử tải lại tin nhắn trước' }: {
  loading: boolean; error: boolean; retry: () => void; disabled: boolean; errorLabel?: string; retryLabel?: string;
}) {
  return <View testID="chat-older-status" style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
    {loading ? <ActivityIndicator size="small" color={colors.brand[500]} accessibilityLabel="Đang tải tin nhắn trước" />
      : error ? <><Text accessibilityRole="alert" style={{ fontSize: 12, color: colors.neutral[600] }}>{errorLabel}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={retryLabel} disabled={disabled}
          onPress={retry} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <AppIcon name="refresh" size={18} color={colors.brand[500]} />
        </Pressable></> : null}
  </View>;
}
