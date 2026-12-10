import React, { createContext, useCallback, useState } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

export const MessageDetailsContext = createContext<(() => void) | null>(null);

/** Message dates are a local disclosure; inspecting them never sends a read receipt. */
export function MessageBubble({ id, style, children, details, messageRef, interactive = false }: {
  id: string; style: StyleProp<ViewStyle>; children: React.ReactNode; details: React.ReactNode;
  messageRef?: (id: string, node: Pick<React.ComponentRef<typeof View>, 'measureInWindow'> | null) => void;
  interactive?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const register = useCallback((node: React.ComponentRef<typeof View> | null) => messageRef?.(id, node), [id, messageRef]);
  return <View ref={register} collapsable={false} style={style}><MessageDetailsContext.Provider value={() => setExpanded(true)}>
    {interactive ? <View>{children}</View> : <Pressable testID={`message-bubble-${id}`} accessibilityRole="button"
    accessibilityHint={expanded ? 'Chạm để ẩn ngày giờ tin nhắn' : 'Chạm để xem ngày giờ tin nhắn'}
    accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}>
    {children}
    </Pressable>}
    {interactive ? <Pressable testID={`message-bubble-${id}`} accessibilityRole="button"
      accessibilityLabel={expanded ? 'Ẩn ngày giờ tin nhắn' : 'Xem ngày giờ tin nhắn'}
      accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}
      style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
      <Text style={{ color: '#7055DB', fontSize: 12 }}>Ngày giờ</Text>
    </Pressable> : null}
    {expanded ? details : null}
  </MessageDetailsContext.Provider></View>;
}
