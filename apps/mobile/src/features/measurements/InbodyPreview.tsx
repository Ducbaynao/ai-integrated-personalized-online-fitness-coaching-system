import { noTouch } from '@/design-system/webTouch';
import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { memo, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { View as Paper, StyleSheet, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { BlurView } from 'expo-blur';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { InbodyBlurTarget } from './InbodyBackdrop';
import { AppIcon } from '@/design-system/components/AppIcon';
import { Reveal } from '@/features/chat/MotionSurface';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import type { PdfMark } from './inbodyPdf';
import type { PreparedPdf, PdfAction } from './prepareInbodyPdf';

const Page = memo(function Page({ marks }: { marks: PdfMark[] }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 595.28 841.89">
      {marks.map((mark, i) => {
        switch (mark.kind) {
          case 'path': return <Path key={i} d={mark.d} transform={`translate(${mark.x} ${mark.y}) scale(${mark.scale})`} fill={mark.color} />;
          case 'circle': return <Circle key={i} cx={mark.x} cy={mark.y} r={mark.r} fill={mark.color} />;
          case 'rect': return <Rect key={i} x={mark.x} y={mark.y} width={mark.width} height={mark.height} fill={mark.color} />;
          case 'line': return <Line key={i} x1={mark.x} y1={mark.y} x2={mark.x2} y2={mark.y2}
            stroke={mark.color} strokeWidth={mark.thickness} />;
          case 'text': return <SvgText key={i} x={mark.x} y={mark.y} fill={mark.color} fontSize={mark.size}
            fontFamily={mark.bold ? 'InbodyBold' : 'InbodyRegular'}>{mark.text}</SvgText>;
        }
      })}
    </Svg>
  );
});

const fit = { zoom: 1, x: 0, y: 0 };
const clamp = (n: number, bound: number) => Math.max(-bound, Math.min(bound, n));

function Viewer({ pdf }: { pdf: PreparedPdf }) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pose, setPose] = useState(fit);
  const width = Math.max(0, Math.min(size.w - 20, (size.h - 20) / Math.SQRT2));
  const height = width * Math.SQRT2;
  const touch = React.useRef({
    start: { ...fit, px: 0, py: 0, distance: 1, count: 0, left: 0, top: 0 }, lastTap: 0, moved: false,
  });
  const constrain = (zoom: number, x: number, y: number) => ({
    zoom,
    x: clamp(x, Math.max(0, (width * zoom - size.w + 20) / 2)),
    y: clamp(y, Math.max(0, (height * zoom - size.h + 20) / 2)),
  });
  const resize = (zoom: number, x = 0, y = 0) => {
    const next = Math.max(1, Math.min(5, zoom));
    setPose(constrain(next, x + (pose.x - x) * next / pose.zoom, y + (pose.y - y) * next / pose.zoom));
  };
  function gesture(event: GestureResponderEvent, begin: boolean) {
    const touches = event.nativeEvent.touches;
    const [a, b = a] = touches;
    if (!a) return;
    const px = (a.pageX + b.pageX) / 2, py = (a.pageY + b.pageY) / 2;
    const distance = Math.max(1, Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY));
    const start = touch.current.start;
    if (begin || start.count !== touches.length) {
      touch.current.start = { ...pose, px, py, distance, count: touches.length,
        left: a.pageX - a.locationX + size.w / 2, top: a.pageY - a.locationY + size.h / 2 };
      touch.current.moved = !begin || touches.length > 1;
      return;
    }
    if (Math.hypot(px - start.px, py - start.py) > 4) touch.current.moved = true;
    if (!touch.current.moved) return;
    const zoom = Math.max(1, Math.min(5, start.zoom * distance / start.distance));
    setPose(constrain(zoom,
      px - start.left + (start.x - start.px + start.left) * zoom / start.zoom,
      py - start.top + (start.y - start.py + start.top) * zoom / start.zoom));
  }
  const finish = () => {
    const now = Date.now();
    if (!touch.current.moved && now - touch.current.lastTap < 340) {
      resize(pose.zoom === 1 ? 2.5 : 1, touch.current.start.px - touch.current.start.left, touch.current.start.py - touch.current.start.top);
      touch.current.lastTap = 0;
    } else touch.current.lastTap = touch.current.moved ? 0 : now;
  };
  const go = (next: number) => { setPage(next); setPose(fit); touch.current.lastTap = 0; };
  return <>
    <View testID="pdf-viewport" style={s.viewport}
      onLayout={({ nativeEvent: { layout } }) => {
        setSize({ w: layout.width, h: layout.height });
        setPose(fit);
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={event => gesture(event, true)}
      onResponderMove={event => gesture(event, false)}
      onResponderRelease={finish}
      onResponderTerminate={() => { touch.current.lastTap = 0; }}>
      {width > 0 && <Paper pointerEvents="none" style={[s.paper, {
        width: width * pose.zoom, height: height * pose.zoom,
        left: (size.w - width * pose.zoom) / 2 + pose.x,
        top: (size.h - height * pose.zoom) / 2 + pose.y,
      }]}>
        <Page marks={pdf.pages[page]} />
      </Paper>}
      <View style={StyleSheet.absoluteFill} />
    </View>
    <View style={s.tools}>
      <View style={s.row}>
        <Tool label="Trang trước" glyph="‹" disabled={!page} onPress={() => go(page - 1)} />
        <Text accessibilityLiveRegion="polite" style={s.pageLabel}>{page + 1} / {pdf.pages.length}</Text>
        <Tool label="Trang sau" glyph="›" disabled={page === pdf.pages.length - 1} onPress={() => go(page + 1)} />
      </View>
      <View style={[s.row, s.pill]}>
        <Tool label="Thu nhỏ" glyph="−" disabled={pose.zoom <= 1} onPress={() => resize(pose.zoom - 0.5)} />
        <Pressable accessibilityRole="button" accessibilityLabel="Vừa trang" style={s.percent} onPress={() => setPose(fit)}>
          <Text testID="pdf-zoom" accessibilityLiveRegion="polite" style={s.zoom}>{Math.round(pose.zoom * 100)}%</Text>
        </Pressable>
        <Tool label="Phóng to" glyph="+" disabled={pose.zoom >= 5} onPress={() => resize(pose.zoom + 0.5)} />
      </View>
    </View>
  </>;
}

function Tool({ label, glyph, disabled, onPress }: { label: string; glyph: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    style={({ pressed }) => [s.tool, (disabled || pressed) && { opacity: 0.32 }]} onPress={onPress}>
    <Text style={s.glyph}>{glyph}</Text>
  </Pressable>;
}

interface Props {
  name: string;
  date: string;
  pdf: PreparedPdf | null;
  error: string;
  notice: string;
  dirty?: boolean;
  busy: boolean;
  onClose: () => void;
  retry: () => void;
  send: (action: PdfAction) => Promise<void>;
}

export function InbodyPreview({ name, date, pdf, error, notice, busy, dirty, onClose, retry, send }: Props) {
  const [full, setFull] = useState(false);
  const { width, height } = useWindowDimensions();
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0 };
  const target = React.useContext(InbodyBlurTarget);
  const compact = height < 500;
  const disabled = !pdf || busy || !!error;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.shade, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" pointerEvents="none" tint="dark" intensity={24} style={StyleSheet.absoluteFill} />
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng nền xem trước" style={StyleSheet.absoluteFill} onPress={onClose} />
        <Reveal scale={0.95} duration={220} accessibilityViewIsModal
          style={[s.dialog, { width: full ? '100%' : '94%', height: full || compact ? '100%' : '91%',
            maxWidth: full ? width : 800, borderRadius: full ? 0 : 23 }]}>
          <View style={[s.header, compact && s.compact]}>
            {width > 355 && <View style={s.badge}><AppIcon name="summary" size={21} color={palette.primary} /></View>}
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={s.title}>Phiếu InBody</Text>
              {!compact && <Text numberOfLines={1} style={s.meta}>{[name, date].filter(Boolean).join(' · ')}</Text>}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={full ? 'Thu gọn' : 'Mở rộng'} style={s.tool} onPress={() => setFull(v => !v)}>
              <Svg width={19} height={19} viewBox="0 0 24 24" stroke={palette.textSecondary} strokeWidth={2} strokeLinecap="round" fill="none">
                <Path d={full ? 'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
              </Svg>
            </Pressable>
            <Pressable testID="pdf-close" accessibilityRole="button" accessibilityLabel="Đóng bản xem trước"
              style={[s.tool, s.close]} onPress={onClose}>
              <AppIcon name="close" size={18} color={palette.textPrimary} />
            </Pressable>
          </View>
          {error || !pdf ? (
            <View style={[s.viewport, s.center]}>
              {error ? <><Text accessibilityRole="alert" style={s.info}>{error}</Text>
                <Pressable accessibilityRole="button" onPress={retry} style={s.secondary}>
                  <Text style={s.zoom}>Thử lại</Text>
                </Pressable></> : <><ActivityIndicator color={palette.primary} /><Text style={s.info}>Đang tạo phiếu…</Text></>}
            </View>
          ) : <Viewer pdf={pdf} />}
          {dirty && <Text style={s.info}>PDF chỉ gồm số đo đã lưu.</Text>}
          {!!notice && <Text accessibilityLiveRegion="polite" style={s.info}>{notice}</Text>}
          <View style={[s.actions, compact && s.compact]}>
            <Pressable testID="pdf-share" accessibilityRole="button" disabled={disabled}
              onPress={() => send('share')} style={[s.secondary, { flex: 1 }, disabled && s.dim]}>
              <AppIcon name="share" color={palette.primary} size={17} /><Text style={s.zoom}>Chia sẻ</Text>
            </Pressable>
            <Pressable testID="pdf-download" accessibilityRole="button" disabled={disabled}
              onPress={() => send('download')} style={[s.primary, disabled && s.dim]}>
              {busy ? <ActivityIndicator color="white" /> : <Svg width={18} height={18} viewBox="0 0 24 24" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" fill="none">
                <Path d="M12 3v12m-5-5 5 5 5-5M3 16v3q0 2 2 2h14q2 0 2-2v-3" />
              </Svg>}
              <Text style={[s.zoom, { color: 'white' }]}>Tải PDF</Text>
            </Pressable>
          </View>
        </Reveal>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  shade: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#17122E80' },
  dialog: { backgroundColor: '#FFFFFF', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 5 },
  title: { fontSize: 18, fontWeight: '700', color: palette.textPrimary },
  meta: { marginTop: 3, fontSize: 12, color: palette.textSecondary },
  badge: { width: 40, height: 42, backgroundColor: palette.brandSoft, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center', marginRight: 5 },
  close: { backgroundColor: palette.canvas, borderRadius: 24 },
  viewport: { flex: 1, backgroundColor: '#EEEDF5', overflow: 'hidden', ...noTouch, userSelect: 'none' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  paper: { position: 'absolute', backgroundColor: '#FFFFFF', boxShadow: '0 3px 12px #18102724' },
  tools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#EEEDF5', padding: 7 },
  row: { flexDirection: 'row', alignItems: 'center' },
  pill: { borderRadius: 24, backgroundColor: '#FFFFFF' },
  tool: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  glyph: { fontSize: 23, color: palette.textPrimary },
  percent: { minHeight: 44, justifyContent: 'center', minWidth: 49, alignItems: 'center' },
  pageLabel: { fontSize: 13, fontWeight: '600', color: palette.textSecondary },
  zoom: { color: palette.primary, fontSize: 14, fontWeight: '600' },
  info: { fontSize: 13, color: palette.textSecondary, textAlign: 'center', paddingHorizontal: 12, marginTop: 5 },
  actions: { flexDirection: 'row', padding: 14, gap: 10 },
  compact: { paddingVertical: 2 },
  primary: { backgroundColor: palette.primary, borderRadius: 15, flex: 1.15, minHeight: 46, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: 6 },
  secondary: { backgroundColor: palette.brandSoft, borderRadius: 15, paddingHorizontal: 10, minHeight: 46,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  dim: { opacity: 0.5 },
});
