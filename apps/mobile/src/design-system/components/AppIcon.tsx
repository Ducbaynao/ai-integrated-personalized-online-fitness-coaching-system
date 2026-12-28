import { useAppearance } from '@/design-system/appearance';
import { nightColor } from '@/design-system/nightPalette';
import { View } from '@/design-system/surfaces';
import React from 'react';

import { SymbolView } from 'expo-symbols';
import { iconSize } from '../tokens/spacing';
import { colors } from '../tokens/colors';

const symbols = {
  coachAward: { ios: 'medal', android: 'workspace_premium', web: 'workspace_premium' },
  sun: { ios:'sun.max', android:'light_mode', web:'light_mode' },
  moon: { ios:'moon.stars', android:'dark_mode', web:'dark_mode' },
  device: { ios:'iphone', android:'smartphone', web:'smartphone' },
  appearanceSettings: { ios:'gearshape', android:'settings', web:'settings' },
  copy: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
  dislike: { ios: 'hand.thumbsdown', android: 'thumb_down', web: 'thumb_down' },
  stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  sparkles: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
  settings: {ios:'gearshape', android:'settings', web:'settings'},
  plannerLock: {ios:'lock.fill', android:'lock', web:'lock'},
  bookmark: {ios:'bookmark', android:'bookmark', web:'bookmark'},
  inbox: {ios:'tray', android:'move_to_inbox', web:'move_to_inbox'},
  plane: {ios:'paperplane', android:'send', web:'send'},
  tick: {ios:'checkmark', android:'check', web:'check'},
  filter: { ios: 'slider.horizontal.3', android: 'tune', web: 'tune' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  menu: { ios: 'line.3.horizontal', android: 'menu', web: 'menu' },
  compose: { ios: 'square.and.pencil', android: 'edit_square', web: 'edit_square' },
  phone: { ios: 'phone', android: 'call', web: 'call' },
  video: { ios: 'video', android: 'videocam', web: 'videocam' },
  microphone: { ios: 'mic', android: 'mic', web: 'mic' },
  send: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
  voice: { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' },
  like: { ios: 'hand.thumbsup', android: 'thumb_up', web: 'thumb_up' },
  qr: { ios: 'qrcode.viewfinder', android: 'qr_code_scanner', web: 'qr_code_scanner' },
  flash: { ios: 'bolt', android: 'flash_on', web: 'flash_on' },
  search: { ios: 'magnifyingglass', android: 'search', web: 'search' },
  up: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
  down: { ios: 'arrow.down', android: 'arrow_downward', web: 'arrow_downward' },
  unfriend: { ios:'person.badge.minus', android:'person_remove', web:'person_remove' },
  block: { ios:'nosign', android:'block', web:'block' },
  trash: { ios: 'trash', android: 'delete', web: 'delete' },
  calendar: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  calendarAdd: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  back: { ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' },
  chat: { ios: 'bubble.left.and.bubble.right', android: 'chat_bubble_outline', web: 'chat_bubble_outline' },
  bell: { ios: 'bell', android: 'notifications', web: 'notifications' },
  attention: { ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' },
  check: { ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' },
  plus: { ios: 'plus', android: 'add', web: 'add' },
  info: { ios: 'info.circle', android: 'info', web: 'info' },
  error: { ios: 'exclamationmark.circle', android: 'error_outline', web: 'error_outline' },
  morning: { ios: 'sunrise', android: 'wb_twilight', web: 'wb_twilight' },
  daylight: { ios: 'sun.max', android: 'light_mode', web: 'light_mode' },
  evening: { ios: 'moon', android: 'dark_mode', web: 'dark_mode' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  shield: { ios: 'checkmark.shield', android: 'verified_user', web: 'verified_user' },
  pause: { ios: 'pause', android: 'pause', web: 'pause' },
  play: { ios: 'play', android: 'play_arrow', web: 'play_arrow' },
  edit: { ios: 'pencil', android: 'edit', web: 'edit' },
  camera: { ios: 'camera', android: 'photo_camera', web: 'photo_camera' },
  photo: { ios: 'photo', android: 'image', web: 'image' },
  showPassword: { ios: 'eye', android: 'visibility', web: 'visibility' },
  hidePassword: { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' },
  workout: { ios: 'dumbbell', android: 'fitness_center', web: 'fitness_center' },
  goal: { ios: 'target', android: 'flag', web: 'flag' },
  exercise: { ios: 'figure.strengthtraining.traditional', android: 'exercise', web: 'exercise' },
  nutrition: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' },
  progress: { ios: 'chart.xyaxis.line', android: 'trending_up', web: 'trending_up' },
  measurement: { ios: 'ruler', android: 'straighten', web: 'straighten' },
  coaching: { ios: 'person.2', android: 'group', web: 'group' },
  knowledge: { ios: 'book', android: 'menu_book', web: 'menu_book' },
  link: { ios: 'link', android: 'link', web: 'link' },
  summary: { ios: 'doc.text', android: 'summarize', web: 'summarize' },
  invitations: { ios: 'person.badge.plus', android: 'person_add', web: 'person_add' },
  profile: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  arrow: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  chevron: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' },
  home: { ios: 'house', android: 'home', web: 'home' },
  chatbot: { ios: 'bubble.left.and.text.bubble.right', android: 'smart_toy', web: 'smart_toy' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
} as const;

export type AppIconName = keyof typeof symbols;

/** Decorative icon. The containing action supplies its accessible text. */
export function AppIcon({ name, color, size = iconSize.medium }: { name: AppIconName; color: string; size?: number }) {
  const { dark } = useAppearance();
  if (dark) color = nightColor(color);
  return (
    <View accessible={false} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ pointerEvents: 'none' }}>
      {name === 'calendarAdd' ? <View style={{ width: size, height: size }}>
        <SymbolView name={symbols.calendarAdd} size={size} tintColor={color} weight="regular" />
        <View style={{ position: 'absolute', right: -1, bottom: -1, width: size * 0.5, height: size * 0.5, borderRadius: 3, backgroundColor: colors.neutral[0], alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ position: 'absolute', width: size * 0.36, height: 1.8, backgroundColor: color }} />
          <View style={{ position: 'absolute', width: 1.8, height: size * 0.36, backgroundColor: color }} />
        </View>
      </View> : <SymbolView name={symbols[name]} size={size} tintColor={color} weight="regular" />}
    </View>
  );
}
