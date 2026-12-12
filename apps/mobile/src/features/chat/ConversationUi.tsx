import React from 'react';
import { ActivityIndicator, Image, type ImageSourcePropType, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as c } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { participantInitials } from './chatParticipants';
import { CoachRing } from './CoachRing';

/** Presentation only. canCoach never implies friendship or coaching authority. */
export function ChatAvatar({ name, source, size = 46, online = false, canCoach = false }: {
  name: string; source?: ImageSourcePropType; size?: number; online?: boolean; canCoach?: boolean;
}) {
  const [failed, setFailed] = React.useState<ImageSourcePropType>();
  const inset = canCoach ? Math.max(2.5, size / 18) : 0;
  const diameter = size - 2 * inset;
  return <View testID="chat-avatar" accessible={false} style={{ width: size, height: size, padding: inset }}>
    {canCoach ? <CoachRing size={size} /> : null}
    <View style={[u.avatar, { width: diameter, height: diameter, borderRadius: diameter / 2 }]}>
      {source && source !== failed
        ? <Image source={source} onError={() => setFailed(source)} style={{ width: diameter, height: diameter, borderRadius: diameter / 2 }} />
        : <Text style={[u.initials, size >= 64 && { fontSize: 24 }]}>{participantInitials(name)}</Text>}
    </View>
    {online ? <View testID="messenger-online" accessible accessibilityLabel="Đang hoạt động" style={[u.onlineDot, size >= 64 && u.onlineLarge]} /> : null}
  </View>;
}

export function ConversationHeader({ title, subtitle, canCoach = false, online = false, back, backLabel, details, detailsDisabled }: {
  title: string; subtitle: string; canCoach?: boolean; online?: boolean; back: () => void; backLabel?: string; details: () => void; detailsDisabled?: boolean;
}) {
  return <View testID="conversation-header" style={conversationUi.threadHead}>
    <Pressable accessibilityRole="button" accessibilityLabel={backLabel ?? 'Quay lại tin nhắn'} style={conversationUi.icon} onPress={back}><AppIcon name="back" color={c.primary} /></Pressable>
    <ChatAvatar name={title} size={38} online={online} canCoach={canCoach} />
    <View style={conversationUi.threadName}><Text numberOfLines={1} accessibilityLabel={canCoach ? `Huấn luyện viên ${title}` : title} style={conversationUi.threadTitle}>{title}</Text><Text style={conversationUi.threadSubtitle}>{subtitle}</Text></View>
    {!detailsDisabled ? <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết cuộc trò chuyện" style={conversationUi.icon} disabled={detailsDisabled} onPress={details}><AppIcon name="info" color={c.primary} /></Pressable> : <View style={conversationUi.icon} />}
  </View>;
}

export function ConversationStatus({ title, message, busy = false, onRetry }: { title: string; message?: string; busy?: boolean; onRetry?: () => void }) {
  return <View style={{ padding: 18, alignItems: 'center', gap: 12 }}>
    {busy ? <ActivityIndicator color={c.primary} accessibilityLabel={title} /> : null}
    <Text accessibilityRole={onRetry ? 'alert' : undefined} style={{ ...typography.bodySmall, color: onRetry ? c.dangerText : c.textSecondary }}>{title}</Text>
    {message ? <Text style={{ ...typography.bodySmall, color: c.textSecondary, textAlign: 'center' }}>{message}</Text> : null}
    {onRetry ? <AppButton label="Thử lại" variant="secondary" onPress={onRetry} /> : null}
  </View>;
}

/** Existing main SOCIAL chat geometry, shared by every coaching entry point. */
export const conversationUi = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas },
  threadScreen: { backgroundColor: c.canvas, flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center' },
  threadHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.neutral[0], borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: 6, gap: 5, minHeight: 68 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  threadName: { flex: 1, minWidth: 0, paddingVertical: 10 },
  threadTitle: { ...typography.label, fontWeight: '700', color: c.textPrimary, fontSize: 16 },
  threadSubtitle: { ...typography.bodySmall, color: c.textSecondary },
  messagesWrap: { flex: 1, position: 'relative' },
  messages: { flexGrow: 1, padding: 16, gap: 10, paddingBottom: 20 },
  bubble: { maxWidth: '85%', padding: 10, borderRadius: 19, gap: 5, alignSelf: 'flex-start', backgroundColor: colors.chat.received, borderWidth: 1, borderColor: colors.chat.receivedBorder },
  mine: { alignSelf: 'flex-end', backgroundColor: c.primary, borderWidth: 0 },
  resourceBubble: { backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.chat.receivedBorder },
  contentBubble: { backgroundColor: 'transparent', borderWidth: 0, padding: 0 },
  messageBody: { ...typography.bodySmall, fontSize: 15, lineHeight: 21, color: c.textPrimary },
  sender: { ...typography.label, fontSize: 11, color: c.primary },
  messageTime: { ...typography.caption, fontSize: 10, color: c.textSecondary },
  captionBubble: { marginTop: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  emptyText: { ...typography.bodySmall, padding: 16, color: c.textSecondary, textAlign: 'center' },
  scrollBottomBtn: { position: 'absolute', right: 16, bottom: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
const u = StyleSheet.create({
  avatar: { backgroundColor: colors.chat.avatar, alignItems: 'center', justifyContent: 'center' },
  initials: { ...typography.h3, fontSize: 17, color: c.primary },
  onlineDot: { position: 'absolute', right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: colors.success[600], borderWidth: 2, borderColor: colors.neutral[0] },
  onlineLarge: { width: 18, height: 18, borderRadius: 9, right: 2, bottom: 2 },
});
