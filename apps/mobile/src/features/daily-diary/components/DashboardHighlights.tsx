import { vibrationEnabled, useMotion } from '@/design-system/feedback';
import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Animated, Platform, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueries } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import moment from 'moment-timezone';
import { AppIcon, type AppIconName } from '@/design-system/components/AppIcon';
import { Reveal } from '@/features/chat/MotionSurface';
import { coachingApi } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope } from '@/features/shared/queryReadScope';
import {
  checkinOptions,
  completedWeeks,
  type TrainingDay,
  resultLabel,
  type Session,
  type useWorkoutCheckins,
} from '../workoutCheckins';
import { GymStarSheet } from './GymStarSheet';
import { weekOf } from '../plannerDates';

const purple = '#5B3DD0',
  ink = '#201C40',
  mint = '#087869',
  muted = '#696785';
const weightPath = '/measurements?metricCode=WEIGHT';
export function useHomePerspective(actor: string, dual: boolean) {
  const key = 'gymstar.home.' + actor;
  const [mine, setMine] = useState(false);
  const touched = React.useRef(false);
  React.useEffect(() => {
    let live = true;
    if (dual) {
      const read = async () =>
        Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : SecureStore.getItemAsync(key);
      void read()
        .then((value) => {
          if (live && !touched.current) setMine(value === 'personal');
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [dual, key]);
  const coaching = dual && !mine;
  const toggle = () => {
    touched.current = true;
    setMine(!mine);
    const value = mine ? 'coach' : 'personal';
    const persist = async () =>
      Platform.OS === 'web'
        ? globalThis.localStorage?.setItem(key, value)
        : SecureStore.setItemAsync(key, value);
    void persist().catch(() => {});
  };
  return { coaching, toggle };
}

export function Greeting({
  name,
  day,
  coach,
  first,
}: {
  name?: string;
  day: string;
  coach: boolean;
  first: boolean;
}) {
  const short = name?.trim().split(/\s+/).at(-1);
  const weekday = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][
    moment.utc(day).day()
  ];
  return (
    <View style={s.greeting}>
      <View style={s.flex}>
        <Text style={s.date}>
          {coach ? 'HUẤN LUYỆN' : weekday.toUpperCase()} · {moment.utc(day).format('DD/MM')}
        </Text>
        <Text style={s.hello} numberOfLines={2}>
          {short ? 'Chào ' + (coach ? 'HLV ' : '') + short + '!' : 'Chào bạn!'}
        </Text>
        {first && <Text style={s.intro}>Tuần đầu tiên, mình tập gì nhỉ?</Text>}
      </View>
      {(first || coach) && (
        <Reveal scale={0.8} duration={380} style={s.medal}>
          <AppIcon name={coach ? 'coaching' : 'workout'} color="#194C48" size={39} />
          <Text style={s.spark}>✦</Text>
        </Reveal>
      )}
    </View>
  );
}
function Action({
  title,
  press,
  icon = 'arrow',
  weak = false,
  disabled = false,
}: {
  title: string;
  press: () => void;
  icon?: AppIconName;
  weak?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [
        s.action,
        weak && s.weak,
        pressed && { transform: [{ scale: 0.98 }] },
        (pressed || disabled) && { opacity: 0.75 },
      ]}
    >
      <Text style={[s.actionLabel, weak && { color: purple }]}>{title}</Text>
      <AppIcon name={icon} color={weak ? purple : 'white'} size={19} />
    </Pressable>
  );
}
function Link({
  icon,
  title,
  note,
  to,
  onPress,
  testID,
}: {
  testID?: string;
  icon: AppIconName;
  title: string;
  note?: string;
  to?: string;
  onPress?: () => void;
}) {
  const router = useRouter();
  const tone =
    icon === 'measurement' || icon === 'check' || icon === 'knowledge'
      ? mint
      : icon === 'nutrition'
        ? '#A64B0B'
        : purple;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      style={({ pressed }) => [s.link, pressed && { backgroundColor: '#F6F5FD' }]}
      onPress={onPress ?? (() => to && router.push(to as never))}
    >
      <View style={[s.icon, { backgroundColor: tone + '12' }]}>
        <AppIcon name={icon} color={tone} size={21} />
      </View>
      <View style={s.flex}>
        <Text style={s.linkTitle}>{title}</Text>
        {!!note && <Text style={s.note}>{note}</Text>}
      </View>
      <AppIcon name="chevron" size={18} color={muted} />
    </Pressable>
  );
}

export function GettingStarted({
  actor,
  hasWeight,
  retryWeight,
  trainer = false,
}: {
  actor: string;
  hasWeight: boolean;
  retryWeight?: () => void;
  trainer?: boolean;
}) {
  const router = useRouter();
  const binding = getAuthSessionBinding();
  const context = useQuery({
    queryKey: ['home-context', actor, binding.authEpoch, binding.capabilityEpoch],
    enabled: !trainer,
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) => coachingApi.getCurrentContext(queryReadScope(binding, signal)),
  });
  const coached =
    !trainer &&
    (context.data?.currentPeriod?.mode === 'HUMAN_COACH' || context.data?.relationship?.status === 'ACTIVE');
  return (
    <Reveal y={12} duration={270}>
      <View style={s.card}>
        <View style={s.line}>
          <AppIcon name="calendarAdd" color={purple} />
          <Text style={s.over}>LỊCH TẬP CỦA BẠN</Text>
        </View>
        <Text style={s.title}>{coached ? 'Tập cùng huấn luyện viên' : 'Chọn buổi tập đầu tiên'}</Text>
        <Text style={s.body}>
          {coached
            ? 'Xem lịch được đề xuất hoặc nhắn HLV để cùng lên kế hoạch.'
            : 'Chọn bài, ngày và giờ phù hợp với bạn. Bạn có thể điều chỉnh lịch sau.'}
        </Text>
        <Action
          title={coached ? 'Xem đề xuất' : 'Lên lịch tập'}
          press={() =>
            router.push((coached ? '/workout-schedule-proposals' : '/(app)/(tabs)/personalize') as never)
          }
        />
      </View>
      <Text style={s.section}>Khám phá thêm</Text>
      <View style={s.group}>
        {retryWeight ? (
            <Link
              testID="home-retry-weight"
              icon="measurement"
              title="Cân nặng"
              note="Chưa tải được · Thử lại"
              onPress={retryWeight}
            />
          ) : !hasWeight && (
          <Link
            testID="home-add-weight"
            icon="measurement"
            title="Ghi cân nặng"
            note="Tạo mốc theo dõi đầu tiên"
            to={weightPath}
          />
        )}
        {!trainer && (
          <Link
            icon="coaching"
            title={coached ? 'Nhắn HLV' : 'Tập cùng HLV'}
            note={coached ? 'Trao đổi về kế hoạch tập' : 'Kết nối bằng mã QR'}
            to={coached ? '/messages' : '/coaching/qr'}
          />
        )}
        <Link
          icon="nutrition"
          title="Lên thực đơn"
          note="Chọn bữa ăn cho ngày đầu tiên"
          to="/(app)/(tabs)/personalize"
        />
        <Link icon="chatbot" title="Hỏi trợ lý AI" note="Tìm hiểu cách bắt đầu" to="/(app)/(tabs)/chatbot" />
      </View>
    </Reveal>
  );
}
type Checkins = ReturnType<typeof useWorkoutCheckins>;
function recorded(row: TrainingDay) {
  if (!row.recordedAt) return '';
  const time = moment(row.recordedAt).tz(row.timezone);
  return time.format(time.format('YYYY-MM-DD') === row.day ? 'HH:mm' : 'HH:mm [ngày] DD/MM');
}

function SuccessBurst() {
  const enabled = useMotion();
  const [value] = useState(() => new Animated.Value(0));
  React.useEffect(() => {
    if (!enabled) return;
    const motion = Animated.timing(value, {
      toValue: 1,
      duration: 900,
      useNativeDriver: Platform.OS !== 'web',
    });
    motion.start();
    return () => motion.stop();
  }, [value, enabled]);
  if (!enabled) return null;
  return (
    <View pointerEvents="none" style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
      <AnimatedView
        style={{
          transform: [{ scale: value.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.3, 1.18, 1] }) }],
        }}
      >
        <AppIcon name="check" size={36} color={mint} />
      </AnimatedView>
      {Array.from({ length: 12 }, (_, i) => {
        const angle = (i * Math.PI) / 6;
        return (
          <AnimatedView
            key={i}
            style={{
              position: 'absolute',
              width: 5,
              height: 8,
              borderRadius: 2,
              backgroundColor: [purple, mint, '#FFAB35'][i % 3],
              opacity: value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateX: Animated.multiply(value, Math.cos(angle) * 90) },
                { translateY: Animated.multiply(value, Math.sin(angle) * 28) },
                { rotate: i * 41 + 'deg' },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

export function Highlight({
  rows,
  day,
  today,
  checkins,
}: {
  rows: TrainingDay[];
  day: string;
  today: string;
  checkins: Checkins;
}) {
  const { dark } = useAppearance();
  const gradientId = 'daily' + React.useId().replace(/[^a-z0-9]/gi, '');
  const row = rows.find((r) => r.day === day);
  const next = rows.find((r) => r.day > day);
  const { mutation, change } = checkins;
  const done = row?.result === 'DONE';
  const editable = row?.editable && row.day === row.today && day === today;
  const undone = editable && !done && mutation.isSuccess &&
    mutation.variables.result === 'UNCONFIRMED' && mutation.variables.row.day === day &&
    row.revision === mutation.variables.row.revision + 1;
  const date = moment.utc(day).format('DD/MM');
  const [finished, finish] = useState<string>();
  const command =
    mutation.isSuccess &&
    mutation.variables.result === 'DONE' &&
    mutation.variables.row.day === day &&
    done &&
    row?.revision === mutation.variables.row.revision + 1
      ? mutation.variables.commandId
      : undefined;
  React.useEffect(() => {
    if (!command || finished === command) return;
    if (vibrationEnabled())
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const timer = setTimeout(() => finish(command), 1100);
    return () => clearTimeout(timer);
  }, [command, finished]);
  if (!row)
    return day !== today ? null : (
      <View style={s.card}>
        <Text style={s.title}>Hôm nay là ngày nghỉ</Text>
        <Text style={s.body}>Nghỉ ngơi cũng là một phần của hành trình tập luyện.</Text>
        {next && (
          <Text style={s.accent}>
            Buổi tiếp theo · {moment.utc(next.day).format('DD/MM')} · {next.sessions[0]?.time}
          </Text>
        )}
      </View>
    );
  const streak = completedWeeks(rows, day);
  const week = rows.filter((r) => weekOf(day).includes(r.day));
  const count = week.filter((r) => r.result === 'DONE').length;
  const when = day === today ? 'hôm nay' : 'ngày ' + date;
  return (
    <Reveal
      key={day + row.result}
      duration={280}
      y={7}
      style={[s.card, { overflow: 'hidden' }, done && s.done]}
    >
      {!done && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor={dark ? "#202035" : "#FDFBFF"} />
                <Stop offset="100%" stopColor={dark ? "#302950" : "#E9E2FF"} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={'url(#' + gradientId + ')'} />
          </Svg>
        </View>
      )}
      {done ? (
        <>
          <View style={s.line}>
            <Reveal run={!!command} scale={0.76} duration={150}><AppIcon name="check" size={24} color={mint} /></Reveal>
            <View style={s.flex}>
              <Text style={[s.linkTitle, { color: mint }]} accessibilityLiveRegion="polite">
                Đã tập {when}
              </Text>
              <Text style={s.note}>Ghi nhận lúc {recorded(row)}</Text>
              {editable && <Text accessibilityLiveRegion="polite" style={[s.note, { color: mint }]}>
                +10 EXP sẽ được cộng lúc 0 giờ.
              </Text>}
            </View>
            {editable && (
              <Pressable
                accessibilityRole="button"
                disabled={mutation.isPending}
                style={s.inline}
                onPress={() => change(row, 'UNCONFIRMED')}
              >
                <Text style={s.accent}>{mutation.isPending ? 'Đang lưu…' : 'Hoàn tác'}</Text>
              </Pressable>
            )}
          </View>
          {command && command !== finished && (
            <Reveal duration={420} y={16}>
              <SuccessBurst />
              <Text style={[s.title, { color: mint, textAlign: 'center' }]}>Tuyệt vời, bạn đã tập!</Text>
              <Text style={[s.body, { textAlign: 'center' }]}>
                {streak >= 2
                  ? 'Duy trì kế hoạch ' + streak + ' tuần liên tiếp'
                  : count === week.length
                    ? 'Đạt mục tiêu tập luyện tuần này!'
                    : count + ' ngày tập trong tuần'}
              </Text>
            </Reveal>
          )}
        </>
      ) : (
        <>
          <View style={s.line}>
            <AppIcon name="workout" size={21} color={purple} />
            <Text style={s.over}>TẬP LUYỆN · {day === today ? 'HÔM NAY' : date}</Text>
          </View>
          <Text style={s.title}>
            {editable ? 'Hôm nay bạn đã tập chưa?' : resultLabel(row)}
          </Text>
          <Text style={s.body}>{row.sessions.length} buổi tập theo kế hoạch</Text>
          {undone && <Text accessibilityLiveRegion="polite" style={s.body}>
            Đã hoàn tác. 10 EXP đang chờ đã được hủy.
          </Text>}
          {editable && (
            <Action
              title={mutation.isPending ? 'Đang lưu…' : 'Đã tập ' + when}
              icon="tick"
              disabled={mutation.isPending}
              press={() => change(row, 'DONE')}
            />
          )}
        </>
      )}
      {mutation.isError && mutation.variables.row.day === day && (
        <Text accessibilityRole="alert" style={s.note}>
          Chưa lưu được. Hãy kiểm tra lại lịch và thử lại.
        </Text>
      )}
    </Reveal>
  );
}

export function DayList({ rows, select }: { rows: TrainingDay[]; select?: (row: Session) => void }) {
  return (
    <>
      {rows.map((row) => (
        <View key={row.day} style={s.listItem}>
          <Text style={s.linkTitle}>
            {moment.utc(row.day).format('DD/MM')} · {resultLabel(row)}
          </Text>
          {!!row.recordedAt && <Text style={s.note}>Ghi nhận lúc {recorded(row)}</Text>}
          {row.sessions.map((item) => (
            <Pressable
              key={item.sessionKey}
              disabled={!select}
              accessibilityRole={select ? 'button' : undefined}
              style={s.inline}
              onPress={() => select?.(item)}
            >
              <Text style={s.note}>
                {item.time} · {item.name}
                {select ? '  ›' : ''}
              </Text>
            </Pressable>
          ))}
        </View>
      ))}
    </>
  );
}
export const CoachDashboard = React.memo(CoachDashboardContent);
function CoachDashboardContent({
  actor,
  today,
  canCoach,
}: {
  actor: string;
  today: string;
  canCoach: boolean;
}) {
  const router = useRouter();
  const binding = getAuthSessionBinding();
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<string>();
  const query = useQuery({
    queryKey: ['home-roster', actor, binding.authEpoch, binding.capabilityEpoch, page],
    queryFn: ({ signal }) => coachingApi.getRelationships(page, 6, queryReadScope(binding, signal), '', true),
    enabled: canCoach,
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  const roster = !canCoach || query.isError ? [] : (query.data?.items ?? []);
  const people = roster.filter((r) => r.trainerId === actor && r.status === 'ACTIVE');
  const invitations = useQuery({
    queryKey: ['home-incoming', actor, binding.authEpoch, binding.capabilityEpoch],
    queryFn: ({ signal }) => coachingApi.getPending('INCOMING', 0, 6, queryReadScope(binding, signal)),
    enabled: canCoach,
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  const pending = invitations.isError
    ? []
    : (invitations.data?.items ?? []).filter((r) => r.trainerId === actor && r.status === 'PENDING');
  const checks = useQueries({
    queries: people.map((r) => ({
      ...checkinOptions(actor, weekOf(today)[0], 7, r.studentId),
      // Only the student currently visible in the detail sheet needs frequent access checks.
      refetchInterval: r.id === detail ? 5000 : 30000,
    })),
  });
  const members = people.map((person, i) => ({
    person,
    rows: checks[i].isError ? [] : (checks[i].data ?? []),
    unknown: checks[i].isError || checks[i].isPending,
  }));
  const sessions = members.flatMap((m) => m.rows.map((row) => ({ row, person: m.person })));
  const daily = sessions.filter(({ row }) => row.day === row.today);
  const trained = daily.filter((s) => s.row.result === 'DONE').length;
  const recent = sessions
    .filter(({ row }) => row.result !== 'UNCONFIRMED' && row.recordedAt)
    .sort((a, b) => Date.parse(b.row.recordedAt!) - Date.parse(a.row.recordedAt!))
    .slice(0, 3);
  const [checking, setChecking] = useState<string>();
  const picked = members.find((m) => m.person.id === detail);
  const openMember = (relationshipId: string) => {
    const index = people.findIndex((r) => r.id === relationshipId);
    if (index < 0) return;
    setChecking(relationshipId);
    setDetail(relationshipId);
    void checks[index].refetch({ cancelRefetch: false }).finally(() => {
      setChecking((current) => (current === relationshipId ? undefined : current));
    });
  };
  const loading = checks.some((q) => q.isPending);
  const limited = members.some((m) => m.unknown);
  const unavailable = loading ? '…' : members.every((m) => m.unknown) ? '—' : null;
  const pageMode = page > 0 || roster.length === 6;
  const tools = (
    <>
      <Text style={s.section}>Công cụ huấn luyện</Text>
      <View style={s.group}>
        {(!people.length || query.isError) && (
          <Link icon="coaching" title="Học viên của tôi" to="/coaching" />
        )}
        {!!people.length && <Link icon="qr" title="Mã kết nối" to="/coaching/my-qr" />}
        <Link icon="exercise" title="Thư viện bài tập" to="/exercises" />
        <Link icon="knowledge" title="Kho giáo án & thực đơn" to="/planner-library" />
        <Link icon="shield" title="Hồ sơ HLV" to="/trainer-profile" />
      </View>
    </>
  );
  if (!canCoach)
    return (
      <View style={s.card}>
        <Text style={s.title}>Hồ sơ huấn luyện viên</Text>
        <Text style={s.body}>Kiểm tra thông tin và trạng thái xác minh để bắt đầu hướng dẫn học viên.</Text>
        <Action title="Xem hồ sơ HLV" press={() => router.push('/trainer-profile' as never)} />
      </View>
    );
  return (
    <Reveal duration={260} y={10}>
      {query.isError ? (
        <View style={s.card}>
          <Text style={s.body}>Chưa tải được danh sách học viên.</Text>
          <Action title="Thử lại" press={() => void query.refetch()} />
        </View>
      ) : query.isPending ? (
        <View style={s.card}>
          <Text style={s.note}>Đang tải học viên…</Text>
        </View>
      ) : people.length === 0 ? (
        <View style={s.card}>
          <Text style={s.over}>KẾT NỐI HỌC VIÊN</Text>
          <Text style={s.title}>
            {pageMode
              ? 'Danh sách học viên'
              : pending.length
                ? 'Kết nối đang chờ bạn'
                : 'Mời học viên đầu tiên'}
          </Text>
          <Text style={s.body}>
            {page > 0
              ? 'Bạn đã xem hết các nhóm học viên.'
              : pending.length
                ? 'Xem lời mời bên dưới để bắt đầu đồng hành cùng học viên.'
                : 'Để học viên quét mã của bạn. Hai bên xác nhận trước khi bắt đầu huấn luyện.'}
          </Text>
          <Action title="Mở mã kết nối" icon="qr" press={() => router.push('/coaching/my-qr' as never)} />
        </View>
      ) : (
        <View style={s.card}>
          <Text style={s.over}>
            {pageMode ? 'NHÓM ' + (page + 1) + ' · ' : ''}HÔM NAY · {moment.utc(today).format('DD/MM')}
          </Text>
          <View style={[s.line, { marginVertical: 12 }]}>
            <View style={s.flex}>
              <Text style={s.figure}>{unavailable ?? daily.length}</Text>
              <Text style={s.note}>Có lịch</Text>
            </View>
            <View style={s.flex}>
              <Text style={[s.figure, { color: mint }]}>{unavailable ?? trained}</Text>
              <Text style={s.note}>Đã tập</Text>
            </View>
            <View style={s.flex}>
              <Text style={s.figure}>{unavailable ?? daily.length - trained}</Text>
              <Text style={s.note}>Chưa ghi nhận</Text>
            </View>
          </View>
          {!loading && daily.length > 0 && (
            <View style={[s.line, { marginBottom: 10 }]}>
              <View style={[s.flex, { height: 8, borderRadius: 4, backgroundColor: '#EEE9FC' }]}>
                <View
                  style={{
                    width: `${(100 * trained) / daily.length}%`,
                    borderRadius: 4,
                    height: 8,
                    backgroundColor: mint,
                  }}
                />
              </View>
              <Text style={s.accent}>{Math.round((100 * trained) / daily.length)}%</Text>
            </View>
          )}
          {limited && !loading && <Text style={s.note}>Chỉ tính học viên có quyền xem và đã tải được.</Text>}
          <Action title="Quản lý học viên" press={() => router.push('/coaching' as never)} />
        </View>
      )}
      {invitations.isError && (
        <Link
          icon="invitations"
          title="Chưa tải được lời mời"
          note="Chạm để thử lại"
          onPress={() => void invitations.refetch()}
        />
      )}
      {!!pending.length && (
        <>
          <Text style={s.section}>Lời mời cần phản hồi</Text>
          <View style={s.group}>
            {pending.map((p) => (
              <Link
                key={p.id}
                title={p.counterparty.displayName}
                icon="invitations"
                to={'/coaching/' + p.id}
              />
            ))}
          </View>
        </>
      )}
      {!!members.length && (
        <>
          <Text style={s.section}>Tuần này của học viên</Text>
          <View style={s.group}>
            {members.map(({ person, rows, unknown }) => {
              const waiting = rows.filter((r) => r.result === 'UNCONFIRMED' && r.day <= r.today).length;
              const done = rows.filter((r) => r.result === 'DONE').length;
              return (
                <Link
                  key={person.id}
                  icon={waiting ? 'attention' : 'profile'}
                  title={person.counterparty.displayName}
                  note={
                    unknown
                      ? loading
                        ? 'Đang tải…'
                        : 'Chưa xem được kết quả'
                      : rows.length
                        ? done +
                          ' / ' +
                          rows.length +
                          ' ngày đã tập' +
                          (waiting ? ' · ' + waiting + ' chưa ghi nhận' : '')
                        : 'Chưa có lịch tập'
                  }
                  onPress={() => openMember(person.id)}
                />
              );
            })}
          </View>
        </>
      )}
      {pageMode && (
        <View style={s.line}>
          {page > 0 && (
            <Pressable style={s.inline} onPress={() => setPage(page - 1)}>
              <Text style={s.accent}>‹ Nhóm trước</Text>
            </Pressable>
          )}
          {roster.length === 6 && (
            <Pressable style={s.inline} onPress={() => setPage(page + 1)}>
              <Text style={s.accent}>Nhóm sau ›</Text>
            </Pressable>
          )}
        </View>
      )}
      {!!recent.length && (
        <>
          <Text style={s.section}>Hoạt động gần đây</Text>
          <View style={s.group}>
            {recent.map(({ person, row }) => (
              <Link
                key={person.id + row.day}
                title={person.counterparty.displayName}
                icon={row.result === 'DONE' ? 'check' : 'history'}
                note={[moment.utc(row.day).format('DD/MM'), 'Ghi nhận lúc ' + recorded(row)]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => openMember(person.id)}
              />
            ))}
          </View>
        </>
      )}
      {tools}
      {picked && (
        <GymStarSheet
          bottom
          title={picked.person.counterparty.displayName}
          onClose={() => setDetail(undefined)}
        >
          <Text style={s.note}>
            {checking === detail
              ? 'Đang kiểm tra quyền xem…'
              : picked.unknown
                ? 'Chưa xem được kết quả. Kiểm tra kết nối và quyền chia sẻ.'
                : 'Kết quả tuần này · Học viên tự xác nhận theo ngày.'}
          </Text>
          {checking !== detail && <DayList rows={picked.rows} />}
          <Action
            title="Xem học viên"
            press={() => {
              setDetail(undefined);
              router.push(('/coaching/' + picked.person.id) as never);
            }}
          />
        </GymStarSheet>
      )}
    </Reveal>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  greeting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 6,
    paddingBottom: 19,
    minHeight: 87,
  },
  hello: { fontSize: 25, fontWeight: '800', color: '#fff', marginTop: 3, letterSpacing: -0.5 },
  intro: { fontSize: 14, color: '#F7F5FF', marginTop: 5, lineHeight: 20 },
  date: { fontWeight: '700', fontSize: 11, letterSpacing: 1, color: '#F3EEFF' },
  medal: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 6,
    borderColor: '#CAEFE9',
    backgroundColor: '#ABF2D9',
    justifyContent: 'center',
    alignItems: 'center',
    transform: [{ rotate: '-12deg' }],
    marginRight: 6,
  },
  spark: { fontSize: 24, position: 'absolute', right: -9, top: -18, color: '#FFEFC1' },
  card: {
    backgroundColor: 'white',
    borderRadius: 21,
    padding: 17,
    borderWidth: 1,
    borderColor: '#EAE6F8',
    marginBottom: 11,
  },
  group: {
    borderRadius: 19,
    backgroundColor: 'white',
    overflow: 'hidden',
    marginBottom: 13,
    borderWidth: 1,
    borderColor: '#EBE9F5',
  },
  done: { backgroundColor: '#EAFCF5', borderColor: '#B6EDD9' },
  over: { fontSize: 12, fontWeight: '700', color: purple, letterSpacing: 0.65 },
  title: { fontSize: 22, lineHeight: 29, color: ink, fontWeight: '700', marginTop: 8 },
  body: { fontSize: 14, color: muted, lineHeight: 20, marginTop: 4, marginBottom: 12 },
  section: { fontSize: 18, fontWeight: '700', color: ink, marginBottom: 10, marginTop: 9 },
  action: {
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: purple,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  actionLabel: { fontSize: 15, color: 'white', fontWeight: '700', flexShrink: 1 },
  weak: { backgroundColor: '#F1EEFF' },
  accent: { fontSize: 14, fontWeight: '700', color: purple },
  link: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#EFECF8',
  },
  linkTitle: { fontSize: 15, color: ink, fontWeight: '600' },
  note: { color: muted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  inline: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  listItem: { paddingVertical: 9, gap: 4, borderBottomWidth: 1, borderColor: '#EFECF8' },
  figure: { fontWeight: '800', fontSize: 24, color: ink },
  icon: { width: 41, height: 41, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
});
