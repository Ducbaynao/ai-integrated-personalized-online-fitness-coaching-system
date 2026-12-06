import React, { createContext, useState } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

export const MessageDetailsContext = createContext<(() => void) | null>(null);

/** Message dates are a local disclosure; inspecting them never sends a read receipt. */
export function MessageBubble({ id, style, children, details, interactive = false }: {
  id: string; style: StyleProp<ViewStyle>; children: React.ReactNode; details: React.ReactNode;
  interactive?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return <View style={style}><MessageDetailsContext.Provider value={() => setExpanded(true)}>
    <Pressable testID={`message-bubble-${id}`} accessibilityRole="button"
    accessible={!interactive}
    accessibilityHint={expanded ? 'Chạm để ẩn ngày giờ tin nhắn' : 'Chạm để xem ngày giờ tin nhắn'}
    accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}>
    {children}
    </Pressable>
    {expanded ? details : null}
  </MessageDetailsContext.Provider></View>;
}
