import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import React, { useState } from 'react';
import { TextInput, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import moment from 'moment-timezone';
import { AppButton } from '@/design-system/components/AppButton';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { useAccountAgenda } from './accountAgenda';
import { screenBack } from '@/features/shared/screenBack';

export function TrainerCalendar({ actor, timezone, studentId }: { actor: string; timezone: string; studentId?: string }) {
  const router = useRouter();
  const [date, choose] = useState(() => moment().tz(timezone).format('YYYY-MM-DD'));
  const [search, setSearch] = useState('');
  const [picker, showPicker] = useState(false);
  const [pending, showPending] = useState(false);
  const month = moment.tz(date, timezone).startOf('month');
  const agenda = useAccountAgenda(actor, timezone, date, true);
  const students = agenda.relations.filter(r => r.trainerId === actor && r.status === 'ACTIVE' && (!studentId || studentId === r.studentId));
  const rows = (pending ? agenda.requests.filter(r => r.trainerId === actor && r.interval).map(r => ({
    id: r.requestId, student: r.studentId, at: moment.parseZone(r.interval!.localStart + r.interval!.startUtcOffset).tz(timezone),
    path: '/appointments/requests/' + r.requestId, title: r.kind === 'CREATE' ? 'Hẹn mới' : 'Đổi lịch',
  })) : agenda.confirmed.map(a => ({ id: a.appointmentId, student: a.studentId, at: moment(a.startAt).tz(timezone),
    path: '/appointments/' + a.appointmentId, title: 'Hẹn tập' })))
    .filter(row => !studentId || row.student === studentId).sort((a, b) => a.at.valueOf() - b.at.valueOf());
  const selected = rows.filter(row => row.at.format('YYYY-MM-DD') === date);
  const marked = new Set(rows.map(row => row.at.format('YYYY-MM-DD')));
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <AppButton label="Quay lại" variant="ghost" onPress={() => screenBack(router, '/coaching')} />
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '700', color: c.textPrimary }}>Lịch hẹn</Text>
        <AppButton label="Tạo" icon="plus" variant="ghost" disabled={Boolean(studentId) && (agenda.busy || Boolean(agenda.error) || students.length !== 1)}
          onPress={() => {
            if (studentId) {
              if (!agenda.busy && !agenda.error && students.length === 1) {
                router.push(('/appointments/new?studentId=' + encodeURIComponent(students[0].studentId)) as never);
              }
              return;
            }
            setSearch('');
            showPicker(true);
          }} />
      </View>
      {studentId && students[0] ? <Text style={{ color: c.textSecondary }}>{students[0].counterparty.displayName}</Text> : null}
      {picker ? <GymStarSheet title="Chọn học viên" onClose={() => showPicker(false)}>
        <TextInput accessibilityLabel="Tìm học viên" placeholder="Tìm theo tên" value={search} onChangeText={setSearch}
          style={{backgroundColor: c.surfaceSubtle, borderRadius: 16, padding: 14, color: c.textPrimary}} />
        {agenda.error ? <AppButton label="Thử lại" onPress={agenda.retry} /> : agenda.busy ? <Text>Đang tải…</Text> :
          !students.length ? <Text>Chưa có học viên đủ điều kiện.</Text> : <>
          {students.filter(r => r.counterparty.displayName.toLowerCase().includes(search.trim().toLowerCase())).map(r =>
            <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={'Đặt lịch với ' + r.counterparty.displayName}
              style={{flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56}}
              onPress={() => { showPicker(false); router.push(('/appointments/new?studentId=' + r.studentId) as never); }}>
              <ChatAvatar name={r.counterparty.displayName} /><Text style={{flex: 1, color: c.textPrimary}}>{r.counterparty.displayName}</Text>
            </Pressable>)}
          {!students.some(r => r.counterparty.displayName.toLowerCase().includes(search.trim().toLowerCase())) ? <Text>Không tìm thấy học viên.</Text> : null}
        </>}
      </GymStarSheet> : null}
      <View style={{ flexDirection: 'row' }}>
        {['Đã xác nhận', 'Chờ phản hồi'].map((name, i) => <Pressable key={name} accessibilityRole="button"
          accessibilityState={{ selected: pending === !!i }} onPress={() => showPending(!!i)}
          style={{ flex: 1, paddingVertical: 14, borderRadius: 22, backgroundColor: pending === !!i ? c.primary : c.surface }}>
          <Text style={{ textAlign: 'center', color: pending === !!i ? 'white' : c.textPrimary }}>{name}</Text>
        </Pressable>)}
      </View>
      <View style={{ backgroundColor: c.surface, borderRadius: 22, padding: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppButton label="‹" accessibilityLabel="Tháng trước" variant="ghost" onPress={() => choose(month.clone().subtract(1,'month').format('YYYY-MM-DD'))} />
          <Text style={{ color: c.textPrimary, fontWeight: '700' }}>Tháng {month.format('MM/YYYY')}</Text>
          <AppButton label="›" accessibilityLabel="Tháng sau" variant="ghost" onPress={() => choose(month.clone().add(1,'month').format('YYYY-MM-DD'))} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {['T2','T3','T4','T5','T6','T7','CN'].map(label => <Text key={label} style={{ width: '14.28%', textAlign: 'center', color: c.textSecondary }}>{label}</Text>)}
          {Array.from({ length: month.daysInMonth() + month.isoWeekday() - 1 }, (_, index) => {
            const day = index + 2 - month.isoWeekday();
            if (day < 1) return <View key={index} style={{ width: '14.28%' }} />;
            const key = month.clone().date(day).format('YYYY-MM-DD');
            return <Pressable key={index} accessibilityRole="button" accessibilityState={{ selected: key === date }}
              accessibilityLabel={month.clone().date(day).format('DD/MM/YYYY') + (marked.has(key) ? ', có lịch' : '')} onPress={() => choose(key)}
              style={{ width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: key === date ? c.primary : c.surface }}>
              <Text style={{ color: key === date ? 'white' : c.textPrimary }}>{day}</Text>
              {marked.has(key) && <View style={{ backgroundColor: key === date ? 'white' : c.primary, width: 5, height: 5, borderRadius: 3 }} />}
            </Pressable>;
          })}
        </View>
      </View>
      {agenda.error ? <AppButton label="Thử lại" onPress={agenda.retry} /> : agenda.busy ? <Text>Đang tải lịch…</Text> :
        !selected.length ? <Text>Không có lịch trong ngày.</Text> : selected.map(row =>
          <NavigationAction key={row.id} icon="calendar" title={row.at.format('HH:mm') + ' · ' + (agenda.names.get(row.student) || 'Học viên')}
            description={row.title} accessibilityLabel={'Xem ' + row.title} onPress={() => router.push(row.path as never)} />)}
    </ScrollView>
  </SafeAreaView>;
}
