import { ActivityIndicator, Pressable, TextInput, Text, View } from '@/design-system/surfaces';
import React, { useLayoutEffect, useRef, useState } from "react";
import { Platform, StyleSheet } from 'react-native';
import { AppIcon } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";

export function ChatTextEntry({
  value,
  onChange,
  onSend,
  onEmoji,
  onFocus,
  onBlur,
  locked,
  busy,
  retry,
  focusRef, inputTestID,
  limit=4000,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onEmoji: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  locked: boolean;
  busy: boolean;
  retry?: boolean;
  limit?: number;
  focusRef?: React.RefObject<React.ComponentRef<typeof TextInput>|null>;
  inputTestID?: string;
}) {
  const [height, setHeight] = useState(40);
  const [focused,setFocused]=useState(false);
  const input = useRef<unknown>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== "web") return;
    const node = input.current as unknown as HTMLTextAreaElement | null;
    if (!node?.style) return;
    node.style.outline="none";
    const measure = () => {
      // scrollHeight includes the current fixed height. Collapse only during measurement.
      node.style.height = "0px";
      const next = value ? Math.max(40, Math.min(104, node.scrollHeight)) : 40;
      node.style.height = next + "px";
    };
    measure();
    let width = node.clientWidth;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (width !== node.clientWidth) { width = node.clientWidth; measure(); }
    });
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [value]);
  return (
    <>
      <View style={[s.field,focused&&{borderColor:colors.brand[500]}]}>
        <TextInput
          ref={(node) => { input.current = node; if(focusRef)focusRef.current=node; }}
          testID={inputTestID}
          accessibilityLabel="Nội dung tin nhắn"
          placeholder="Nhắn tin"
          value={value}
          onChangeText={onChange}
          onFocus={()=>{setFocused(true);onFocus?.();}}
          onBlur={()=>{setFocused(false);onBlur?.();}}
          editable={!locked}
          multiline
          maxLength={limit}
          onContentSizeChange={(e) =>
            Platform.OS !== "web" && setHeight(
              value ? Math.max(40, Math.min(104, e.nativeEvent.contentSize.height)) : 40,
            )
          }
          onKeyPress={(e) => {
            const key = e.nativeEvent as typeof e.nativeEvent & {
              shiftKey?: boolean;
            };
            if (Platform.OS === "web" && key.key === "Enter" && !key.shiftKey) {
              e.preventDefault();
              if (!busy && value.length<=limit && value.trim()) onSend();
            }
          }}
          style={[s.input, Platform.OS==='web' && {outlineWidth:0}, { height: value ? height : 40 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Biểu tượng cảm xúc"
          disabled={locked}
          onPress={onEmoji}
          style={s.icon}
        >
          <Text style={{ color: colors.brand[500], fontSize: 22 }}>☺</Text>
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          retry
            ? "Thử gửi lại"
            : value.trim()
              ? "Gửi tin nhắn"
              : "Gửi lượt thích"
        }
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy || value.length>limit}
        onPress={onSend}
        style={[s.icon, (!!value.trim() || retry) && s.send]}
      >
        {busy ? (
          <ActivityIndicator color={value.trim() ? "white" : colors.brand[500]} />
        ) : (
          <AppIcon
            name={value.trim() || retry ? "send" : "like"}
            color={value.trim() || retry ? "white" : colors.brand[500]}
            size={24}
          />
        )}
      </Pressable>
    </>
  );
}
const s = StyleSheet.create({
  field: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-end",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
  },
  input: {
    ...typography.bodySmall,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    color: colors.neutral[900],
  },
  send: { backgroundColor:colors.brand[500],borderRadius:22,marginHorizontal:4 },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
