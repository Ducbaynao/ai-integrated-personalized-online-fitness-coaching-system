import { SafeAreaView, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import { screenBack } from '@/features/shared/screenBack';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Switch } from 'react-native';

import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { colors } from '@/design-system/tokens/colors';
import { AppIcon } from '@/design-system/components/AppIcon';
import { CoachingButton, CoachingState } from '@/features/coaching/components/CoachingUi';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { formatTimezoneDisplay, resolveNewRecordDefaultTimezone } from '@/features/shared/timezoneUtils';
import {
  pushApi,
  pushCategories,
  PushCategory,
  PushPreferenceInput,
  reminderApi,
  ReminderCategory,
} from '@/services/pushApi';

const switchColors = {
  thumbColor: colors.neutral[0],
  trackColor: { false: colors.neutral[600], true: colors.brand[600] },
  ...(Platform.OS === 'web' ? { activeThumbColor: colors.neutral[0], activeTrackColor: colors.brand[600] } : {}),
};

interface ConfirmReceipt {
  sessionToken: symbol;
  contextVersion: number;
  actor: string;
  role: string;
  category: PushCategory;
  timezone: string;
  quietHoursStart: string;
  quietHoursEnd: string;
}

export default function PushSettingsScreen() {
  const { user, activeCapability, status } = useAuth();
  // Remount cleanly whenever actor/capability/status transitions (including A -> B -> A or role switches)
  // so every previous session's confirmation callbacks and async continuations become permanently inert.
  const sessionKey = `${user?.id ?? ''}:${activeCapability ?? ''}:${status ?? ''}`;
  return <PushSettingsSession key={sessionKey} />;
}

function PushSettingsSession() {
  const { user, activeCapability } = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const cache = useQueryClient();
  const router = useRouter();
  const queryKey = ['push-preferences', actor, role];
  const query = useQuery({ queryKey, enabled: !!actor, gcTime: 0, queryFn: pushApi.list });
  const reminderKey = ['reminder-preferences', actor, role];
  const reminderQuery = useQuery({
    queryKey: reminderKey,
    enabled: !!actor,
    gcTime: 0,
    queryFn: reminderApi.list,
  });

  const mountedRef = useRef(true);
  const activePushOpRef = useRef<symbol | null>(null);

  const [sessionToken] = useState<symbol>(() => Symbol('push-session'));
  const [contextVersion, setContextVersion] = useState(0);
  const [selectedZone, setSelectedZone] = useState(() => resolveNewRecordDefaultTimezone());
  const [targetCategory, setTargetCategory] = useState<PushCategory>(
    () => (pushCategories[0]?.[0] ?? 'CHAT') as PushCategory,
  );
  const [editing, setEditing] = useState(false);
  const [pickerExpanded, setPickerExpanded] = useState(false);
  const [quietStart, setQuietStart] = useState('');
  const [quietEnd, setQuietEnd] = useState('');
  const [formError, setFormError] = useState('');
  const [savingPushOp, setSavingPushOp] = useState<symbol | null>(null);

  const liveRef = useRef<{
    sessionToken: symbol;
    contextVersion: number;
    actor: string;
    role: string;
    selectedZone: string;
    quietStart: string;
    quietEnd: string;
  } | null>(null);

  useLayoutEffect(() => {
    mountedRef.current = true;
    liveRef.current = { sessionToken, contextVersion, actor, role, selectedZone, quietStart, quietEnd };
  }, [actor, contextVersion, quietEnd, quietStart, role, selectedZone, sessionToken]);

  useLayoutEffect(() => {
    return () => {
      mountedRef.current = false;
      liveRef.current = null;
      activePushOpRef.current = null;
    };
  }, []);

  const invalidateContext = () => {
    const nextVersion = contextVersion + 1;
    if (liveRef.current) {
      liveRef.current = { ...liveRef.current, contextVersion: nextVersion };
    }
    setContextVersion(nextVersion);
    activePushOpRef.current = null;
    setSavingPushOp(null);

    setFormError('');
  };

  const isHandlerSnapshotValid = useCallback(
    (snapshot: ConfirmReceipt | null | undefined): snapshot is ConfirmReceipt => {
      const live = liveRef.current;
      if (!snapshot || !mountedRef.current || !live) return false;
      return (
        live.sessionToken === snapshot.sessionToken &&
        live.contextVersion === snapshot.contextVersion &&
        live.actor === snapshot.actor &&
        live.role === snapshot.role &&
        live.selectedZone === snapshot.timezone &&
        live.quietStart === snapshot.quietHoursStart &&
        live.quietEnd === snapshot.quietHoursEnd
      );
    },
    [],
  );

  const makeSnapshot = (category: PushCategory): ConfirmReceipt | null => {
    if (!actor) return null;
    return {
      sessionToken,
      contextVersion,
      actor,
      role,
      category,
      timezone: selectedZone,
      quietHoursStart: quietStart,
      quietHoursEnd: quietEnd,
    };
  };

  const reminderMutation = useMutation({
    mutationFn: ({
      type,
      enabled,
    }: {
      type: ReminderCategory;
      enabled: boolean;
      startToken: symbol;
      startActor: string;
      startRole: string;
    }) => reminderApi.set(type, enabled),
    onSuccess: (_data, vars) => {
      if (!mountedRef.current || liveRef.current?.sessionToken !== vars.startToken) return;
      void cache.invalidateQueries({ queryKey: ['reminder-preferences', vars.startActor, vars.startRole] });
    },
    onError: (error, vars) => {
      if (!mountedRef.current || liveRef.current?.sessionToken !== vars.startToken) return;
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        cache.removeQueries({ queryKey: ['reminder-preferences', vars.startActor, vars.startRole] });
      }
      setFormError(error instanceof Error ? error.message : 'Không thể lưu tùy chọn nhắc lịch.');
    },
  });

  const save = async (
    category: PushCategory,
    title: string,
    enabled: boolean,
    buttonSnapshot: ConfirmReceipt | null,
  ) => {
    if (
      !isHandlerSnapshotValid(buttonSnapshot) ||
      buttonSnapshot.category !== category ||
      activePushOpRef.current !== null
    ) {
      return;
    }
    const effectiveTimezone = buttonSnapshot.timezone;
    if (!effectiveTimezone) {
      setFormError('Hãy chọn múi giờ cho ' + title + '.');
      return;
    }
    if (
      (quietStart === '') !== (quietEnd === '') ||
      (quietStart &&
        (!/^\d{2}:\d{2}$/.test(quietStart) || !/^\d{2}:\d{2}$/.test(quietEnd) || quietStart === quietEnd))
    ) {
      setFormError('Giờ yên tĩnh cần hai mốc HH:mm khác nhau hoặc để trống cả hai.');
      return;
    }

    const opId = Symbol('push-set');
    const startToken = buttonSnapshot.sessionToken;
    activePushOpRef.current = opId;
    setSavingPushOp(opId);
    setFormError('');

    const input: PushPreferenceInput = {
      enabled,
      timezone: effectiveTimezone,
      quietHoursStart: quietStart || null,
      quietHoursEnd: quietEnd || null,
    };

    try {
      await pushApi.set(category, input);
      if (
        !mountedRef.current ||
        liveRef.current?.sessionToken !== startToken ||
        activePushOpRef.current !== opId
      ) {
        return;
      }
      setEditing(false);
      invalidateContext();
      setFormError('');
      void cache.invalidateQueries({ queryKey });
    } catch (error) {
      if (
        !mountedRef.current ||
        liveRef.current?.sessionToken !== startToken ||
        activePushOpRef.current !== opId
      ) {
        return;
      }
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        cache.removeQueries({ queryKey });
      }
      setFormError(error instanceof Error ? error.message : 'Không thể lưu tùy chọn.');
    } finally {
      if (mountedRef.current && liveRef.current?.sessionToken === startToken && activePushOpRef.current === opId) {
        activePushOpRef.current = null;
        setSavingPushOp(null);
      }
    }
  };

  const concealed = query.isError && query.error instanceof ApiError && [403, 404].includes(query.error.status);
  useEffect(() => {
    if (concealed) cache.removeQueries({ queryKey: ['push-preferences', actor, role] });
  }, [concealed, cache, actor, role]);
  const reminderConcealed =
    reminderQuery.isError &&
    reminderQuery.error instanceof ApiError &&
    [403, 404].includes(reminderQuery.error.status);
  useEffect(() => {
    if (reminderConcealed) cache.removeQueries({ queryKey: ['reminder-preferences', actor, role] });
  }, [reminderConcealed, cache, actor, role]);

  const targetCategoryEntry = pushCategories.find(([cat]) => cat === targetCategory) ?? pushCategories[0];
  const activeTargetCategory = (targetCategoryEntry?.[0] ?? 'CHAT') as PushCategory;
  const activeTargetTitle = targetCategoryEntry?.[1] ?? 'Tin nhắn';
  const settings = query.data?.find((item) => item.eventType === activeTargetCategory);
  const shown = pushCategories.filter(([key]) => key !== 'APPOINTMENT' && key !== 'APPOINTMENT_REMINDER');
  const subscribed = shown.filter(([key]) =>
    query.data?.some((item) => item.eventType === key && item.enabled),
  ).length;
  const reminder = reminderQuery.data?.some((item) => item.type === 'WORKOUT_REMINDER' && item.enabled) ?? false;
  const snapshot = makeSnapshot(activeTargetCategory);
  const busy = savingPushOp !== null;
  function open(cat: PushCategory) {
    const original = query.data?.find((item) => item.eventType === cat);
    invalidateContext();
    setTargetCategory(cat);
    setSelectedZone(original?.timezone || user?.timezone || resolveNewRecordDefaultTimezone());
    setQuietStart(original?.quietHoursStart?.slice(0, 5) ?? '');
    setQuietEnd(original?.quietHoursEnd?.slice(0, 5) ?? '');
    setPickerExpanded(false);
    setEditing(true);
  }
  function close() {
    if (busy) return;
    invalidateContext();
    setEditing(false);
  }
  const toggler = (on: boolean) => {
    invalidateContext();
    setQuietStart(on ? '22:00' : '');
    setQuietEnd(on ? '07:00' : '');
  };
  return (
    <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
      <ScrollView testID="push-settings" contentContainerStyle={s.container}>
        <View style={s.top}>
          <Pressable
            accessibilityLabel="Quay lại cài đặt"
            accessibilityRole="button"
            style={s.icon}
            onPress={() => screenBack(router, '/settings')}
          >
            <AppIcon name="back" color="white" />
          </Pressable>
          <Text accessibilityRole="header" style={s.heading}>Thông báo &amp; nhắc nhở</Text>
        </View>
        <View style={s.content}>
          <View style={[s.box, { padding: 16, gap: 7 }]}>
            <View style={s.row}>
              <AppIcon name="bell" color="#08746D" />
              <Text style={s.label}>Trên điện thoại</Text>
              {query.isSuccess && (
                <Text style={s.accent}>
                  {subscribed} / {shown.length} loại đang bật
                </Text>
              )}
            </View>
            <Text style={s.note}>Khi tắt thông báo đẩy, bạn vẫn xem được tin trong ứng dụng.</Text>
          </View>
          <Text style={s.section}>Nhắc trong ứng dụng</Text>
          <View style={s.box}>
            {reminderQuery.isPending ? (
              <CoachingState busy title="Đang tải" message="Vui lòng chờ." />
            ) : reminderQuery.isError ? (
              <CoachingState
                title="Chưa tải được"
                message="Thử lại để xem cài đặt."
                onRetry={() => reminderQuery.refetch()}
              />
            ) : (
              <View style={[s.row, s.item]}>
                <Text style={s.label}>Buổi tập</Text>
                <Switch
                  accessibilityLabel="Nhắc buổi tập trong ứng dụng"
                  value={reminder}
                  disabled={reminderMutation.isPending}
                  {...switchColors}
                  onValueChange={(enabled) => {
                    setFormError('');
                    reminderMutation.mutate({
                      type: 'WORKOUT_REMINDER',
                      enabled,
                      startActor: actor,
                      startRole: role,
                      startToken: sessionToken,
                    });
                  }}
                />
              </View>
            )}
          </View>
          <Text style={s.section}>Thông báo đẩy</Text>
          <View style={s.box}>
            {query.isPending ? (
              <CoachingState busy title="Đang tải" message="Vui lòng chờ." />
            ) : query.isError ? (
              <CoachingState
                title="Chưa tải được"
                message="Thử lại để xem tùy chọn."
                onRetry={() => query.refetch()}
              />
            ) : (
              shown.map(([cat, title]) => {
                const current = query.data.find((item) => item.eventType === cat);
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={cat}
                    onPress={() => open(cat)}
                    testID={'push-target-category-' + cat}
                    style={({ pressed }) => [s.row, s.item, pressed && { backgroundColor: '#F7F4FF' }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={s.label}>{title}</Text>
                      {current?.enabled && !!current.quietHoursStart && (
                        <Text style={s.note}>
                          Yên tĩnh {current.quietHoursStart.slice(0, 5)} – {current.quietHoursEnd?.slice(0, 5)}
                        </Text>
                      )}
                    </View>
                    <Text style={current?.enabled ? s.accent : s.note}>{current?.enabled ? 'Bật' : 'Tắt'}</Text>
                    <AppIcon name="chevron" size={18} color="#736F8E" />
                  </Pressable>
                );
              })
            )}
          </View>
          {!editing && !!formError && (
            <Text accessibilityRole="alert" style={s.error}>
              {formError}
            </Text>
          )}
          <Text style={[s.note, { marginTop: 12 }]}>Chọn từng loại để đặt giờ yên tĩnh và xác nhận múi giờ.</Text>
        </View>
      </ScrollView>
      {editing && query.isSuccess && (
        <GymStarSheet title={activeTargetTitle} bottom onClose={close}>
          <TimezoneContextPicker
            testIDPrefix="push-timezone"
            label="Múi giờ"
            value={selectedZone}
            disabled={busy}
            expanded={pickerExpanded}
            onToggleExpanded={() => setPickerExpanded((v) => !v)}
            extraTimezones={query.data.map((item) => item.timezone)}
            onChange={(zone) => {
              setSelectedZone(zone);
              setPickerExpanded(false);
              invalidateContext();
            }}
          />
          <View style={[s.row, { minHeight: 54 }]}>
            <Text style={s.label}>Giờ yên tĩnh</Text>
            <Switch
              accessibilityLabel="Giờ yên tĩnh"
              disabled={busy}
              value={!!quietStart}
              onValueChange={toggler}
              {...switchColors}
            />
          </View>
          {!!quietStart && (
            <View style={s.row}>
              <ClockField
                title="Từ"
                time={quietStart}
                disabled={busy}
                change={(v) => {
                  invalidateContext();
                  setQuietStart(v);
                }}
              />
              <ClockField
                title="Đến"
                time={quietEnd}
                disabled={busy}
                change={(v) => {
                  invalidateContext();
                  setQuietEnd(v);
                }}
              />
            </View>
          )}
          <Text style={s.note}>
            Áp dụng cho {activeTargetTitle.toLowerCase()} theo {formatTimezoneDisplay(selectedZone)}. Điện thoại có
            thể hỏi quyền hiển thị thông báo khi bật.
          </Text>
          {!!formError && (
            <Text accessibilityRole="alert" style={s.error}>
              {formError}
            </Text>
          )}
          <CoachingButton
            testID="push-confirm-timezone-button"
            label={settings?.enabled ? 'Xác nhận thay đổi' : 'Xác nhận và bật'}
            busy={busy}
            disabled={busy}
            onPress={() => void save(activeTargetCategory, activeTargetTitle, true, snapshot)}
          />
          {settings?.enabled && (
            <CoachingButton
              testID="push-disable"
              label="Tắt loại thông báo này"
              secondary
              disabled={busy}
              onPress={() => void save(activeTargetCategory, activeTargetTitle, false, snapshot)}
            />
          )}
        </GymStarSheet>
      )}
    </SafeAreaView>
  );
}

function ClockField({
  title,
  time,
  disabled,
  change,
}: {
  title: string;
  time: string;
  disabled: boolean;
  change: (time: string) => void;
}) {
  const fields = time.split(':').map(Number);
  const step = (i: number, delta: number) => {
    const max = i === 0 ? 24 : 60;
    const next = fields.map((n, j) => (i === j ? (n + delta + max) % max : n));
    change(next.map((n) => String(n).padStart(2, '0')).join(':'));
  };
  return (
    <View style={{ flex: 1, alignItems: 'center', backgroundColor: '#F5F3FC', borderRadius: 16 }}>
      <Text style={[s.note, { marginTop: 9 }]}>{title}</Text>
      <View style={s.row}>
        {fields.map((n, i) => (
          <View key={i} style={{ alignItems: 'center' }}>
            {[1, -1].map((delta) => (
              <React.Fragment key={delta}>
                {delta === -1 && <Text style={s.section}>{String(n).padStart(2, '0')}</Text>}
                <Pressable
                  disabled={disabled}
                  style={s.icon}
                  accessibilityRole="button"
                  accessibilityLabel={title + ' ' + (delta > 0 ? 'tăng ' : 'giảm ') + (i ? '5 phút' : 'giờ')}
                  onPress={() => step(i, delta * (i ? 5 : 1))}
                >
                  <AppIcon name={delta > 0 ? 'up' : 'down'} color="#5D3BCD" size={18} />
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        ))}
      </View>
      <Text style={[s.accent, { marginBottom: 8 }]}>{time}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8F7FD' },
  container: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingBottom: 32 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#6645D5',
    padding: 16,
    paddingBottom: 38,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  heading: { color: 'white', fontSize: 21, fontWeight: '700', flex: 1 },
  icon: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF22',
  },
  content: { paddingHorizontal: 17, marginTop: -23 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { color: '#211C40', fontSize: 15, fontWeight: '600', flexShrink: 1, flexGrow: 1 },
  note: { color: '#66617C', fontSize: 13, lineHeight: 19 },
  accent: { color: '#5C3ACD', fontWeight: '700', fontSize: 13 },
  error: { color: '#B12142', fontSize: 14, marginTop: 8 },
  box: { backgroundColor: 'white', borderWidth: 1, borderColor: '#EBE8F8', borderRadius: 20, overflow: 'hidden' },
  item: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#EEEBF5',
  },
  section: { fontSize: 18, color: '#211C40', fontWeight: '700', marginTop: 18, marginBottom: 10 },
});
