import { Pressable, KeyboardAvoidingView, ScrollView, Text, TextInput, View, SafeAreaView } from '@/design-system/surfaces';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { AppIcon } from '@/design-system/components/AppIcon';

import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Platform, AccessibilityInfo, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { ExercisePicker } from '@/features/exercise/ExercisePicker';
import { useExerciseDetail } from '@/features/exercise/exerciseQueries';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import { createCommandKey } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { ExerciseSummary } from '@/types/exercise';
import { WorkoutExerciseState, WorkoutPlanSummary, WorkoutPlanVersionDetail, WorkoutPrescriptionInput, WorkoutSessionInput } from '@/types/workoutPlan';
import { workoutStyles as styles } from './components/WorkoutUi';
import { removeStudentWorkoutPlanCache } from './workoutPlanCache';
import { isWorkoutAuthorityLoss, isWorkoutStaleConflict, workoutPlanErrorMessage } from './workoutPlanMessages';
import { useWorkoutPlan, useWorkoutPlanVersion, workoutPlanQueryKeys } from './workoutPlanQueries';
import { useWorkoutPlanContext, WorkoutPlanContext } from './useWorkoutPlanContext';
import { WorkoutPlanContextNotice } from './components/WorkoutPlanContextNotice';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';

type Mode = 'create' | 'draft' | 'publish';
type Actor = 'STUDENT' | 'TRAINER';
type EditorPrescription = WorkoutPrescriptionInput & { exerciseId?: string; exerciseName?: string; variationName?: string; exerciseState?: WorkoutExerciseState };
type EditorSession = Omit<WorkoutSessionInput, 'prescriptions'> & { localId: string; prescriptions: EditorPrescription[] };

interface BuilderProps { mode: Mode; planId?: string; versionId?: string; relationshipId?: string; studentId?: string }

const newSession = (index: number): EditorSession => ({ localId: createCommandKey(), weekNumber: 1, dayNumber: index + 1, sequenceNumber: index + 1, name: `Buổi ${index + 1}`, focus: null, estimatedDurationMinutes: null, notes: null, prescriptions: [] });
function move<T>(items: T[], from: number, to: number): T[] { if (to < 0 || to >= items.length) return items; const result = [...items]; const [item] = result.splice(from, 1); result.splice(to, 0, item); return result; }
function mapVersion(detail?: WorkoutPlanVersionDetail): EditorSession[] {
  return detail?.sessions.map((session) => ({ localId: session.id, weekNumber: session.weekNumber, dayNumber: session.dayNumber, sequenceNumber: session.sequenceNumber, name: session.name, focus: session.focus, estimatedDurationMinutes: session.estimatedDurationMinutes, notes: session.notes, prescriptions: session.prescriptions.map((item) => ({ exerciseVariationId: item.exerciseVariationId, sequenceNumber: item.sequenceNumber, targetSets: item.targetSets, targetRepsMin: item.targetRepsMin, targetRepsMax: item.targetRepsMax, targetLoad: item.targetLoad, restSeconds: item.restSeconds, durationSeconds: item.durationSeconds, instructions: item.instructions, exerciseId: item.exercise.exerciseId ?? undefined, exerciseName: item.exercise.exerciseName ?? undefined, variationName: item.exercise.variationName ?? undefined, exerciseState: item.exercise.state })) })) ?? [];
}
function toInput(sessions: EditorSession[]): WorkoutSessionInput[] {
  return sessions.map((session, index) => ({ weekNumber: session.weekNumber, dayNumber: session.dayNumber, sequenceNumber: index + 1, name: session.name.trim(), focus: session.focus?.trim() || null, estimatedDurationMinutes: session.estimatedDurationMinutes, notes: session.notes?.trim() || null, prescriptions: session.prescriptions.map((item, itemIndex) => ({ exerciseVariationId: item.exerciseVariationId, sequenceNumber: itemIndex + 1, targetSets: item.targetSets, targetRepsMin: item.targetRepsMin, targetRepsMax: item.targetRepsMax, targetLoad: item.targetLoad, restSeconds: item.restSeconds, durationSeconds: item.durationSeconds, instructions: item.instructions?.trim() || null })) }));
}

export function WorkoutPlanBuilderScreen(props: BuilderProps) {
  if (props.relationshipId && props.studentId) return <TrainerWorkoutPlanBuilder {...props} relationshipId={props.relationshipId} studentId={props.studentId} />;
  return <StudentWorkoutPlanBuilder {...props} />;
}

function StudentWorkoutPlanBuilder({ mode, planId = '', versionId = '' }: BuilderProps) {
  const { user, activeCapability } = useAuth();
  const studentId = user?.id ?? '';
  const planQuery = useWorkoutPlan(studentId, planId, mode !== 'create');
  const plan = planQuery.data?.plan;
  const effectiveVersionId = versionId || planQuery.data?.currentVersion?.id || '';
  const versionQuery = useWorkoutPlanVersion(studentId, planId, effectiveVersionId, mode !== 'create');
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) return <AppCard title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để chỉnh sửa kế hoạch." state="info" />;
  if (mode === 'create') {
    const binding = getAuthSessionBinding();
    return <StudentCreatePlan key={`${studentId}:${binding.authEpoch}:${binding.capabilityEpoch}`} studentId={studentId} />;
  }
  if (planQuery.isPending || versionQuery.isPending) return <AppCard title="Đang tải trình chỉnh sửa" message="Vui lòng chờ trong giây lát." state="loading" />;
  if (planQuery.isError || versionQuery.isError || !plan || !versionQuery.data) return <AppCard title="Không thể mở trình chỉnh sửa" message={workoutPlanErrorMessage(planQuery.error ?? versionQuery.error)} onRetry={() => { planQuery.refetch(); versionQuery.refetch(); }} state="error" />;
  const allowed = plan.decisionOwnerType === 'STUDENT' && plan.decisionOwnerId === studentId && plan.readContext === 'CURRENT' && (mode === 'draft' ? plan.status === 'DRAFT' : ['ACTIVE', 'PAUSED'].includes(plan.status));
  if (!allowed) return <AppCard testID="builder-denied" title="Không thể chỉnh sửa trực tiếp" message="Kế hoạch không thuộc quyền quyết định hiện tại của bạn. Kế hoạch do huấn luyện viên tạo cần quy trình kế nhiệm riêng." state="error" />;
  return <WorkoutPlanEditor key={`STUDENT-${mode}-${effectiveVersionId}-${plan.aggregateVersion}`} mode={mode} actor="STUDENT" studentId={studentId} plan={plan} version={versionQuery.data} />;
}

function StudentCreatePlan({ studentId }: { studentId: string }) {
  const context = useWorkoutPlanContext(studentId, true);
  if (!context.opened) return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content}><WorkoutPlanContextNotice context={context} /></ScrollView></SafeAreaView>;
  return <WorkoutPlanEditor mode="create" actor="STUDENT" studentId={studentId} context={context} />;
}

function TrainerWorkoutPlanBuilder({ mode, relationshipId, studentId, planId = '', versionId = '' }: BuilderProps & { relationshipId: string; studentId: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const planQuery = useWorkoutPlan(studentId, planId, mode !== 'create');
  const plan = planQuery.data?.plan;
  const effectiveVersionId = versionId || planQuery.data?.currentVersion?.id || '';
  const versionQuery = useWorkoutPlanVersion(studentId, planId, effectiveVersionId, mode !== 'create');
  const authorityError = relationshipQuery.error ?? sharingQuery.error ?? planQuery.error ?? versionQuery.error;

  useEffect(() => {
    if (isWorkoutAuthorityLoss(authorityError)) {
      removeStudentWorkoutPlanCache(client, studentId);
      router.replace('/coaching' as never);
    }
  }, [authorityError, client, router, studentId]);

  if (activeCapability !== 'TRAINER') return <AppCard title="Chỉ dành cho Huấn luyện viên" message="Bạn chưa có quyền thực hiện thao tác này." state="info" />;
  if (relationshipQuery.isPending || sharingQuery.isPending || (mode !== 'create' && (planQuery.isPending || versionQuery.isPending))) return <AppCard title="Đang tải trình chỉnh sửa" message="Vui lòng chờ trong giây lát." state="loading" />;
  if (relationshipQuery.isError || sharingQuery.isError || (mode !== 'create' && (planQuery.isError || versionQuery.isError))) return <AppCard title="Không thể mở trình chỉnh sửa" message={workoutPlanErrorMessage(authorityError)} onRetry={() => { relationshipQuery.refetch(); sharingQuery.refetch(); if (mode !== 'create') { planQuery.refetch(); versionQuery.refetch(); } }} state="error" />;

  const relationship = relationshipQuery.data?.relationship;
  const currentPeriod = relationshipQuery.data?.currentPeriod;
  const permission = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const relationshipValid = relationship?.trainerId === user?.id && relationship?.studentId === studentId && relationship?.status === 'ACTIVE' && currentPeriod?.mode === 'HUMAN_COACH';
  const canManage = permission?.state === 'ALLOWED' && permission.accessLevel === 'MANAGE';
  const ownerValid = mode === 'create' || (plan?.studentId === studentId && plan.decisionOwnerType === 'TRAINER' && plan.decisionOwnerId === user?.id && plan.readContext === 'CURRENT');
  const stateValid = mode === 'create' || (mode === 'draft' ? plan?.status === 'DRAFT' : ['ACTIVE', 'PAUSED'].includes(plan?.status ?? ''));
  if (!relationshipValid || !canManage || !ownerValid || !stateValid || (mode !== 'create' && (!plan || !versionQuery.data))) return <AppCard testID="builder-denied" title="Không thể chỉnh sửa kế hoạch" message="Kiểm tra lại kỳ huấn luyện, quyền quản lý và trạng thái kế hoạch." state="error" />;
  return <WorkoutPlanEditor key={`TRAINER-${mode}-${effectiveVersionId}-${plan?.aggregateVersion ?? 0}`} mode={mode} actor="TRAINER" studentName={relationship?.counterparty?.displayName} relationshipId={relationshipId} studentId={studentId} plan={plan} version={versionQuery.data} />;
}

function WorkoutPlanEditor({ mode, actor, studentName, studentId, relationshipId, plan, version, context }: { mode: Mode; actor: Actor; studentName?:string; studentId: string; relationshipId?: string; plan?: WorkoutPlanSummary; version?: WorkoutPlanVersionDetail; context?: WorkoutPlanContext }) {
  const router = useRouter(); const client = useQueryClient(); const theme = getSemanticColors(useColorScheme() === 'dark');
  const [name, setName] = useState(plan?.name ?? ''); const [description, setDescription] = useState(plan?.description ?? '');
  const [reason, setReason] = useState(''); const [summary, setSummary] = useState(''); const [sessions, setSessions] = useState<EditorSession[]>(() => mapVersion(version));
  const [initialDraft] = useState(() => JSON.stringify({ name, description, reason, summary, sessions }));
  const [folded,setFolded] = useState<Record<string,boolean>>({});
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [extra, setExtra] = useState<Record<string, boolean>>({});
  const [more,setMore] = useState<string | null>(null);
  const [pickerSession, setPickerSession] = useState<number | null>(null); const [selectedExercise, setSelectedExercise] = useState<ExerciseSummary | null>(null); const [variationExercise, setVariationExercise] = useState<ExerciseSummary | null>(null);
  const exerciseDetail = useExerciseDetail(variationExercise?.id); const commandKey = useRef<string | null>(null);
  const mounted = useRef(true);
  const builderScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const revealSession = useRef<string | null>(null);
  const binding = useRef(getAuthSessionBinding());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrentEditor = () => {
    const current = getAuthSessionBinding();
    return mounted.current && binding.current.authEpoch === current.authEpoch && binding.current.capabilityEpoch === current.capabilityEpoch;
  };
  const dirty = () => { commandKey.current = null; };
  const updateSession = (index: number, patch: Partial<EditorSession>) => { dirty(); setSessions((items) => items.map((item, i) => i === index ? { ...item, ...patch } : item)); };
  const updatePrescription = (sessionIndex: number, itemIndex: number, patch: Partial<EditorPrescription>) => { dirty(); setSessions((items) => items.map((session, i) => i !== sessionIndex ? session : { ...session, prescriptions: session.prescriptions.map((item, j) => j === itemIndex ? { ...item, ...patch } : item) })); };
  const valid = useMemo(() => {
    if (!name.trim() || name.trim().length > 200) return false;
    if (mode === 'publish' && (!reason.trim() || reason.trim().length > 100 || sessions.length === 0)) return false;
    return sessions.every((session) => {
      if (!session.name.trim() || session.name.trim().length > 180 || session.weekNumber < 1 || session.dayNumber < 1) return false;
      if (session.estimatedDurationMinutes !== null && session.estimatedDurationMinutes < 1) return false;
      return session.prescriptions.every((item) => Boolean(item.exerciseVariationId)
        && (item.exerciseState === undefined || item.exerciseState === 'ACTIVE')
        && (item.targetSets === null || item.targetSets > 0)
        && (item.targetRepsMin === null || item.targetRepsMin >= 0)
        && (item.targetRepsMax === null || item.targetRepsMax >= 0)
        && (item.targetRepsMin === null || item.targetRepsMax === null || item.targetRepsMax >= item.targetRepsMin)
        && (item.targetLoad === null || item.targetLoad >= 0)
        && (item.restSeconds === null || item.restSeconds >= 0)
        && (item.durationSeconds === null || item.durationSeconds >= 0));
    });
  }, [mode, name, reason, sessions]);
  const mutation = useMutation({
    mutationFn: async () => {
      if (!isCurrentEditor()) throw new Error('Phiên chỉnh sửa đã thay đổi.');
      if (context && !await context.refresh()) throw new Error('Hãy kiểm tra chế độ tập trước khi lưu.');
      if (!isCurrentEditor()) throw new Error('Phiên chỉnh sửa đã thay đổi.');
      const key = commandKey.current ?? createCommandKey(); commandKey.current = key;
      const content = { name: name.trim(), description: description.trim() || null, sessions: toInput(sessions) };
      if (mode === 'create') return workoutPlanApi.create(studentId, content, key);
      if (!plan) throw new Error('Không tìm thấy kế hoạch');
      return mode === 'draft' ? workoutPlanApi.updateDraft(plan.id, plan.aggregateVersion, content, key) : workoutPlanApi.publish(plan.id, plan.aggregateVersion, { reason: reason.trim(), summary: summary.trim() || null, sessions: content.sessions }, key);
    },
    onSuccess: async (result) => {
      if (!isCurrentEditor()) return;
      commandKey.current = null;
      await client.invalidateQueries({ queryKey: workoutPlanQueryKeys.student(studentId) });
      if (!isCurrentEditor()) return;
      AccessibilityInfo.announceForAccessibility(mode === 'publish' ? 'Phiên bản chiến lược mới đã được phát hành.' : 'Bản nháp đã được lưu.');
      discardGuard.release(() => router.replace(actor === 'TRAINER' ? `/students/${studentId}/workout-plans/${result.planId}?relationshipId=${relationshipId}` as never : `/workout-plans/${result.planId}` as never));
    },
    onError: async (error) => {
      if (!isCurrentEditor()) return;
      if (context && error instanceof ApiError && ['COACHING_PERIOD_REQUIRED', 'WORKOUT_PLAN_ACCESS_DENIED'].includes(error.errorResponse?.errorCode ?? '')) {
        await context.refresh();
      }
      if (!isCurrentEditor()) return;
      if (actor === 'TRAINER' && isWorkoutAuthorityLoss(error)) {
        removeStudentWorkoutPlanCache(client, studentId);
        discardGuard.release(() => router.replace('/coaching' as never));
      } else if (isWorkoutStaleConflict(error) && plan) {
        commandKey.current = null;
        await client.invalidateQueries({ queryKey: workoutPlanQueryKeys.detail(studentId, plan.id) });
      }
    },
  });
  const discardGuard = useDraftDiscard(initialDraft !== JSON.stringify({ name, description, reason, summary, sessions }) || mutation.isPending,
    () => undefined, `workout-plan-editor:${actor}:${studentId}:${plan?.id ?? ''}`, mutation.isPending);
  const addVariation = React.useCallback((variationId:string, variationName:string) => { if (pickerSession === null || !variationExercise || !sessions[pickerSession]) return; const item: EditorPrescription = { exerciseVariationId: variationId, sequenceNumber: sessions[pickerSession].prescriptions.length + 1, targetSets: 3, targetRepsMin: 8, targetRepsMax: 12, targetLoad: null, restSeconds: 60, durationSeconds: null, instructions: null, exerciseId: variationExercise.id, exerciseName: variationExercise.name, variationName, exerciseState: 'ACTIVE' }; commandKey.current = null; setSessions(items => items.map((session, index) => index === pickerSession ? { ...session, prescriptions: [...session.prescriptions, item] } : session)); AccessibilityInfo.announceForAccessibility(`Đã thêm ${variationExercise.name}, ${variationName}`); setPickerSession(null); setVariationExercise(null); setSelectedExercise(null); }, [pickerSession, sessions, variationExercise]);
  useEffect(() => {
    const detail = exerciseDetail.data;
    if (variationExercise && detail?.id === variationExercise.id && detail.variations.length === 1 && !exerciseDetail.isError && !exerciseDetail.isFetching) {
      const only = detail.variations[0];
      const timer = setTimeout(() => addVariation(only.id, only.name), 0);
      return () => clearTimeout(timer);
    }
  }, [variationExercise,exerciseDetail.data,exerciseDetail.isError,exerciseDetail.isFetching,addVariation]);
  const discard = () => {
    if (mutation.isPending) return;
    if (router.canGoBack?.()) router.back();
    else router.replace((actor === 'TRAINER' ? `/coaching/${relationshipId}/schedule-proposals` : '/workout-plans') as never);
  };

  return <SafeAreaView style={[styles.screen, { backgroundColor: theme.canvas }]}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView ref={builderScroll} testID="workout-plan-builder-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]} keyboardShouldPersistTaps="handled">
    <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}><Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={{width:44,height:44,justifyContent:'center'}} onPress={discard}><AppIcon name="back" color={theme.primary} /></Pressable><Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary, flex: 1 }]}>{mode === 'create' ? actor === 'TRAINER' ? 'Tạo kế hoạch' : 'Tạo kế hoạch tự tập' : mode === 'draft' ? 'Chỉnh sửa bản nháp' : 'Tạo phiên bản mới'}</Text></View>
    {studentName ? <View style={{flexDirection:'row',alignItems:'center',gap:12,padding:12,backgroundColor:theme.surface,borderRadius:16}}>
      <ChatAvatar name={studentName} canCoach={false} /><Text style={[styles.label,{color:theme.textPrimary,flex:1}]}>{studentName}</Text>
    </View> : null}
    {mode === 'publish' ? <AppCard title="Phiên bản mới" message="Các buổi tập đã tạo sẽ được giữ nguyên."  state="info" /> : null}
    {context ? <WorkoutPlanContextNotice context={context} hasDraft /> : null}
    <AppCard title="Thông tin kế hoạch" icon="workout"><Field inputTestID={actor === 'TRAINER' ? 'plan-name-input' : undefined} label="Tên kế hoạch" value={name} maxLength={200} onChange={(value) => { dirty(); setName(value); }} /><Field label="Mô tả kế hoạch" value={description} multiline onChange={(value) => { dirty(); setDescription(value); }} />{mode === 'publish' ? <><Field label="Lý do thay đổi" value={reason} maxLength={100} onChange={(value) => { dirty(); setReason(value); }} /><Field label="Tóm tắt thay đổi" value={summary} multiline onChange={(value) => { dirty(); setSummary(value); }} /></> : null}</AppCard>
    {sessions.map((session, sessionIndex) => <View key={session.localId} onLayout={event => {
      if (revealSession.current !== session.localId) return;
      revealSession.current = null;
      builderScroll.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 8), animated: false });
    }}><AppCard testID={`builder-session-${sessionIndex}`}>
      <AppButton label={`${session.name || 'Buổi ' + (sessionIndex + 1)} · ${session.prescriptions.length} bài${session.estimatedDurationMinutes ? ' · '+session.estimatedDurationMinutes+' phút' : ''} ${(folded[session.localId] ?? sessionIndex>0) ? '⌄' : '⌃'}`} variant="ghost"
        onPress={() => setFolded(old => ({...old,[session.localId]:!(old[session.localId] ?? sessionIndex>0)}))} />
      {!(folded[session.localId] ?? sessionIndex>0) ? <>
      <Field label={`Tên buổi ${sessionIndex + 1}`} value={session.name} maxLength={180} onChange={(value) => updateSession(sessionIndex, { name: value })} /><View style={[styles.row, { flexWrap: 'nowrap' }]}><NumberField label="Tuần" value={session.weekNumber} min={1} onChange={(value) => updateSession(sessionIndex, { weekNumber: value ?? 1 })} /><NumberField label="Ngày" value={session.dayNumber} min={1} onChange={(value) => updateSession(sessionIndex, { dayNumber: value ?? 1 })} /><NumberField label="Phút" value={session.estimatedDurationMinutes} min={1} onChange={(value) => updateSession(sessionIndex, { estimatedDurationMinutes: value })} /></View><AppButton variant="ghost" label={extra[session.localId] ? 'Ẩn chi tiết buổi' : 'Trọng tâm và ghi chú'} onPress={() => setExtra(prev => ({ ...prev, [session.localId]: !prev[session.localId] }))} />
      {extra[session.localId] && <><Field label="Trọng tâm" value={session.focus ?? ''} maxLength={160} onChange={(value) => updateSession(sessionIndex, { focus: value })} /><Field label="Ghi chú buổi tập" value={session.notes ?? ''} multiline onChange={(value) => updateSession(sessionIndex, { notes: value })} /></>}
      {session.prescriptions.map((item, itemIndex) => <View key={`${item.exerciseVariationId}-${itemIndex}`} style={[local.prescription, { borderColor: theme.border, backgroundColor: theme.surfaceSubtle }]}><Text style={[styles.label, { color: theme.textPrimary }]}>{itemIndex + 1}. {item.exerciseName ?? 'Bài tập'}{item.variationName && item.variationName.trim().toLowerCase() !== item.exerciseName?.trim().toLowerCase() ? ` · ${item.variationName}` : ''}</Text>{item.exerciseState && item.exerciseState !== 'ACTIVE' ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Bài tập trong lịch sử này {item.exerciseState === 'ARCHIVED' ? 'đã lưu trữ' : 'không còn khả dụng'}; hãy xóa và chọn bài tập đang hoạt động khác trước khi lưu.</Text> : null}<View style={styles.row}><NumberField label="Hiệp" value={item.targetSets} min={1} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { targetSets: value })} /><NumberField label="Số lần lặp từ" value={item.targetRepsMin} min={0} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { targetRepsMin: value })} /><NumberField label="Số lần lặp đến" value={item.targetRepsMax} min={0} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { targetRepsMax: value })} /></View><NumberField label="Thời lượng giây" value={item.durationSeconds} min={0} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { durationSeconds: value })} /><AppButton variant="ghost" label="Tùy chọn bài tập" onPress={() => setMore(more === session.localId+':'+itemIndex ? null : session.localId+':'+itemIndex)} />
      {more === session.localId+':'+itemIndex ? <><View style={styles.row}><DecimalField label="Mức tạ"  value={item.targetLoad} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { targetLoad: value })} /><NumberField label="Nghỉ giây" value={item.restSeconds} min={0} onChange={(value) => updatePrescription(sessionIndex, itemIndex, { restSeconds: value })} /></View><Field label={`Hướng dẫn bài tập ${itemIndex + 1}`} value={item.instructions ?? ''} multiline onChange={(value) => updatePrescription(sessionIndex, itemIndex, { instructions: value })} /><View style={styles.row}><AppButton label="Đưa lên" disabled={itemIndex === 0} onPress={() => updateSession(sessionIndex, { prescriptions: move(session.prescriptions, itemIndex, itemIndex - 1) })} variant="ghost" icon="up" /><AppButton label="Đưa xuống" disabled={itemIndex === session.prescriptions.length - 1} onPress={() => updateSession(sessionIndex, { prescriptions: move(session.prescriptions, itemIndex, itemIndex + 1) })} variant="ghost" icon="down" /><AppButton label="Xóa bài tập" onPress={() => updateSession(sessionIndex, { prescriptions: session.prescriptions.filter((_, i) => i !== itemIndex) })} variant="secondary" tone="danger" icon="trash" /></View></> : null}</View>)}
      <AppButton label="Thêm bài tập" onPress={() => { setPickerSession(sessionIndex); setSelectedExercise(null); }} variant="secondary" icon="plus" /><View style={styles.row}>{sessionIndex !== 0 ? <AppButton label="Đưa buổi lên" onPress={() => { dirty(); setSessions((items) => move(items, sessionIndex, sessionIndex - 1)); }} variant="ghost" icon="up" /> : null}{sessionIndex !== sessions.length - 1 ? <AppButton label="Đưa buổi xuống" onPress={() => { dirty(); setSessions((items) => move(items, sessionIndex, sessionIndex + 1)); }} variant="ghost" icon="down" /> : null}<AppButton label="Xóa buổi" onPress={() => setRemoveId(session.localId)} variant="secondary" tone="danger" icon="trash" /></View></> : null}</AppCard></View>)}
    <AppButton testID="add-session-button" label="Thêm buổi tập" onPress={() => { dirty();
      const added = newSession(sessions.length);
      revealSession.current = added.localId;
      setFolded(old => ({ ...old, [added.localId]: false }));
      setSessions(items => [...items, added]); }} variant="secondary" icon="plus" />
    {!valid && name.trim() && sessions.length ? <Text accessibilityRole="alert" style={[styles.body,{color:theme.dangerText}]}>Kiểm tra tên buổi, số hiệp và khoảng số lần lặp.</Text> : null}
    {mutation.isError ? <AppCard testID="builder-error" title="Chưa thể lưu kế hoạch" message={workoutPlanErrorMessage(mutation.error)} state="error" /> : null}</ScrollView>
    <View style={{width:'100%',maxWidth:layout.mobileContentMaxWidth,alignSelf:'center',padding:12,backgroundColor:theme.surface}}><AppButton testID={actor === 'TRAINER' ? 'save-plan-button' : 'save-workout-plan-button'} label={mutation.isPending ? 'Đang lưu' : mode === 'publish' ? 'Phát hành phiên bản' : 'Lưu bản nháp'} loading={mutation.isPending} disabled={!valid || mutation.isPending || Boolean(context && !context.ready)} onPress={() => { if (!context || context.ready) mutation.mutate(); }} icon="check" /></View>
    <Modal visible={pickerSession !== null && !variationExercise} animationType="slide" accessibilityViewIsModal onRequestClose={() => { setPickerSession(null); setSelectedExercise(null); }}><ExercisePicker selectedExercise={selectedExercise} onSelectionChange={setSelectedExercise} onConfirm={setVariationExercise} onCancel={() => { setPickerSession(null); setSelectedExercise(null); }} /></Modal>
    <Modal visible={variationExercise !== null} transparent animationType="fade" accessibilityViewIsModal onRequestClose={() => setVariationExercise(null)}><SafeAreaView style={{ flex: 1, backgroundColor: theme.canvas }}><KeyboardAvoidingView style={[local.backdrop, { backgroundColor: theme.canvas }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView style={local.modalScroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets><AppCard testID="variation-picker"><Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Chọn biến thể của {variationExercise?.name}</Text>{exerciseDetail.isPending ? <AppCard title="Đang tải biến thể" message="Vui lòng chờ trong giây lát." state="loading" /> : null}{exerciseDetail.isError ? <AppCard title="Không thể tải biến thể" message="Hãy thử lại." onRetry={() => exerciseDetail.refetch()} state="error" /> : null}{exerciseDetail.data?.variations.map((variation) => <NavigationAction key={variation.id} title={variation.name} icon="exercise" description={variation.defaultVariation ? 'Biến thể mặc định' : undefined} accessibilityLabel={`Chọn biến thể ${variation.name}`} onPress={() => addVariation(variation.id, variation.name)} />)}<AppButton label="Quay lại chọn bài tập" onPress={() => setVariationExercise(null)} variant="secondary" icon="back" /></AppCard></ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
  </KeyboardAvoidingView>
    {removeId && <GymStarSheet title="Xóa buổi tập?" onClose={() => setRemoveId(null)}>
      <Text style={{ color: theme.textPrimary }}>{sessions.find(item => item.localId === removeId)?.name} và các bài trong buổi này sẽ bị xóa khỏi bản nhập.</Text>
      <AppButton label="Giữ lại" onPress={() => setRemoveId(null)} />
      <AppButton label="Xác nhận xóa buổi" tone="danger" variant="secondary" onPress={() => {
        dirty();
        setSessions(items => items.filter(item => item.localId !== removeId));
        setRemoveId(null);
      }} />
    </GymStarSheet>}
    <DraftDiscardSheet guard={discardGuard} /></SafeAreaView>;
}

function Field({ inputTestID, label, value, onChange, maxLength, multiline = false }: { inputTestID?: string; label: string; value: string; onChange: (value: string) => void; maxLength?: number; multiline?: boolean }) { const theme = getSemanticColors(useColorScheme() === 'dark'); return <View style={local.field}><Text style={[styles.label, { color: theme.textPrimary }]}>{label}</Text><TextInput testID={inputTestID} accessibilityLabel={label} value={value} onChangeText={onChange} maxLength={maxLength} multiline={multiline} style={[styles.input, multiline && local.multiline, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surface }]} /></View>; }
function NumberField({ label, value, min, onChange }: { label: string; value: number | null; min: number; onChange: (value: number | null) => void }) { const theme = getSemanticColors(useColorScheme() === 'dark'); return <View style={local.number}><Text style={[styles.body, { color: theme.textSecondary }]}>{label}</Text><TextInput accessibilityLabel={label} keyboardType="numeric" value={value === null ? '' : String(value)} onChangeText={(text) => { if (!text.trim()) onChange(null); else if (/^\d+$/.test(text)) onChange(Math.max(min, Number(text))); }} style={[local.numberInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surface }]} /></View>; }
function DecimalField({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) { const theme = getSemanticColors(useColorScheme() === 'dark'); return <View style={local.number}><Text style={[styles.body, { color: theme.textSecondary }]}>{label}</Text><TextInput accessibilityLabel={label} keyboardType="decimal-pad" value={value === null ? '' : String(value)} onChangeText={(text) => { if (!text.trim()) onChange(null); else if (/^\d+(?:[.,]\d*)?$/.test(text)) onChange(Number(text.replace(',', '.'))); }} style={[local.numberInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surface }]} /></View>; }
const local = StyleSheet.create({
  field: { gap: spacing.sm },
  multiline: { minHeight: 88, paddingVertical: spacing.md, textAlignVertical: 'top' },
  prescription: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  number: { minWidth: 0, maxWidth: '100%', flexBasis: '45%', flexGrow: 1, flexShrink: 1, gap: spacing.sm },
  numberInput: { minHeight: layout.buttonHeight, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, ...typography.h3, fontVariant: ['tabular-nums'] },
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  modalScroll: { flexGrow: 0, width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' },
});
