import { useMotion } from '@/design-system/feedback';
import { SafeAreaView, ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { apiErrorMessage, experienceLabels, genderOptions } from '@/localization/displayLabels';
import { useAuth } from '@/features/auth/AuthContext';
import { studentProfileApi } from '@/services/studentProfileApi';
import { ApiError } from '@/types/auth';
import { Gender, TrainingExperienceLevel } from '@/types/student';
import { validateStudentProfileForm } from './studentValidation';
import { DateInputField } from '@/components/ui/DateInputField';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { GymStarLogo } from '@/design-system/components/GymStarLogo';

import { periodError, totalMonths, TrainingPeriodFields } from './TrainingPeriodFields';
import { WelcomeArt, WelcomeBackground, WelcomeIcon } from './WelcomeArt';

const EXPERIENCE_OPTIONS: { label: string; value: TrainingExperienceLevel }[] = [
  { label: experienceLabels.BEGINNER, value: 'BEGINNER' },
  { label: experienceLabels.INTERMEDIATE, value: 'INTERMEDIATE' },
  { label: experienceLabels.ADVANCED, value: 'ADVANCED' },
];

export function StudentOnboardingScreen({ fromChat = false }: { fromChat?: boolean } = {}) {
  const router = useRouter();
  const { user, refreshUser, logout } = useAuth();
  const finish = () => {
    if (fromChat && router.canGoBack()) router.back();
    else router.replace('/(app)/(tabs)');
  };
  const trainerOnly = user?.capabilities?.hasTrainerProfile && !user.capabilities.hasStudentProfile;
  const isDark = useColorScheme() === 'dark';

  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [trainingExperienceLevel, setTrainingExperienceLevel] = useState<TrainingExperienceLevel | null>(null);
  const [years, setYears] = useState('');
  const [trainingExperienceMonths, setTrainingExperienceMonths] = useState('');
  const [page, setPage] = useState(0);
  const reduce = !useMotion();
  const [slide] = useState(() => new Animated.Value(1));
  const [pop] = useState(() => new Animated.Value(1));
  const [progress] = useState(() => new Animated.Value(0));
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const motion = Platform.OS !== 'web';
  const isSubmittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const months = totalMonths(years, trainingExperienceMonths);



  useEffect(() => {
    if (reduce) { progress.setValue(page ? 1 : 0); slide.setValue(1); return; }
    slide.setValue(0);
    const transition = Animated.parallel([
      Animated.timing(slide, { toValue: 1, duration: 290, useNativeDriver: motion }),
      Animated.timing(progress, { toValue: page ? 1 : 0, duration: 320, useNativeDriver: false }),
    ]);
    transition.start();
    return () => transition.stop();
  }, [page, reduce, motion, progress, slide]);

  const selectLevel = (value: TrainingExperienceLevel | null) => {
    setTrainingExperienceLevel(value);
    if (!reduce && value) {
      pop.setValue(.65);
      Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: motion }).start();
    }
  };

  const changePeriod = (nextYears: string, nextMonths: string) => {
    setYears(nextYears);
    setTrainingExperienceMonths(nextMonths);
    setFieldErrors({});
    if (totalMonths(nextYears, nextMonths) === 0) {
      selectLevel('BEGINNER');
    }
  };

  const changeLevel = (value: TrainingExperienceLevel) => {
    if (months === 0 && value !== 'BEGINNER') changePeriod('', '');
    selectLevel(value === trainingExperienceLevel && months !== 0 ? null : value);
  };

  const moveTo = (step: number) => {
    Keyboard.dismiss();
    setErrorMessage(null);
    setFieldErrors({});
    scroll.current?.scrollTo({ y: 0, animated: false });
    setPage(step);
  };

  const next = () => {
    const error = periodError(years, trainingExperienceMonths);
    if (error) {
      setFieldErrors({ trainingExperienceMonths: error });
      return;
    }
    moveTo(1);
  };

  const submitProfile = async (skipDetails = false, skipPersonal = false) => {
    if (isSubmittingRef.current) return;
    setErrorMessage(null);
    setFieldErrors({});
    const birth = skipPersonal ? '' : dateOfBirth;
    if (!skipDetails) {
      const errors = validateStudentProfileForm({ dateOfBirth: birth, trainingExperienceMonths });
      if (errors.dateOfBirth) {
        setFieldErrors({ dateOfBirth: errors.dateOfBirth });
        return;
      }
    }
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      await studentProfileApi.createStudentProfile(skipDetails ? { onboardingCompleted: true } : {
        dateOfBirth: birth || null,
        gender: skipPersonal ? null : gender,
        trainingExperienceLevel,
        trainingExperienceMonths: months,
        onboardingCompleted: true,
      });
      if (!skipDetails) {
        moveTo(2);
        await new Promise<void>(resolve => setTimeout(resolve, 850));
      }
      await refreshUser(trainerOnly ? 'TRAINER' : 'STUDENT');
      finish();
    } catch (err) {
      setPage(skipDetails ? 0 : 1);
      if (err instanceof ApiError) {
        // Recovery logic for 409 Conflict: single refreshUser() check
        if (err.status === 409) {
          try {
            const refreshed = await refreshUser(trainerOnly ? 'TRAINER' : 'STUDENT');
            if (refreshed?.capabilities?.hasStudentProfile) {
              finish();
              return;
            }
          } catch {
            // Ignore refresh error and show original 409 error below
          }
        }

        if (err.errorResponse?.fieldErrors && err.errorResponse.fieldErrors.length > 0) {
          const map: Record<string, string> = {};
          err.errorResponse.fieldErrors.forEach((fe) => {
            map[fe.field] = 'Giá trị chưa hợp lệ. Vui lòng kiểm tra lại.';
          });
          if (map.dateOfBirth || map.gender) setPage(1);
          if (map.trainingExperienceMonths || map.trainingExperienceLevel) setPage(0);
          setFieldErrors(map);
        }
        setErrorMessage(apiErrorMessage(err, 'Không thể hoàn tất hồ sơ học viên.'));
      } else {
        setErrorMessage('Có lỗi xảy ra. Vui lòng kiểm tra kết nối và thử lại.');
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Swallowed
    }
  };

  const theme = getSemanticColors(isDark);
  const text = { color: theme.textPrimary };
  const muted = { color: theme.textSecondary };
  const accent = isDark ? colors.brand[300] : colors.brand[700];
  const option = (selected: boolean) => ({
    borderColor: selected ? accent : theme.border,
    backgroundColor: selected ? theme.brandSoft : theme.surface,
  });
  const message = fieldErrors.gender || fieldErrors.trainingExperienceMonths || fieldErrors.trainingExperienceLevel || errorMessage;
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <KeyboardAvoidingView testID="onboarding-screen" style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <View style={styles.header}>
              <WelcomeBackground />
              <WelcomeArt page={page} level={EXPERIENCE_OPTIONS.findIndex(o => o.value === trainingExperienceLevel)} reduce={reduce} />
              <View style={styles.row}>
                <GymStarLogo tone="white" size={23} />
                {page !== 2 && (
                  <Pressable testID={page ? 'skip-personal' : 'skip-button'} accessibilityRole="button"
                    accessibilityLabel={page ? 'Bỏ qua thông tin cá nhân' : 'Tiếp tục mà chưa nhập thông tin'}
                    disabled={isSubmitting} style={styles.tap}
                    onPress={() => submitProfile(page === 0, page === 1)}>
                    <Text style={styles.later}>{page ? 'Bỏ qua' : 'Để sau'}</Text>
                  </Pressable>
                )}
              </View>
              <View style={styles.hello} accessibilityLiveRegion="polite">
                <Text style={styles.greeting} accessibilityRole="header">{['Chào bạn!', 'Về bạn', 'Sẵn sàng!'][page]}</Text>
                <Text style={styles.line}>{[trainerOnly ? 'Thêm hồ sơ tập luyện.' : 'Cùng làm quen nhé.', 'Thêm một chút nhé.', 'Bắt đầu cùng GymStar.'][page]}</Text>
              </View>
            </View>
            <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
              <View style={styles.row}>
                <View style={[styles.track, { backgroundColor: theme.surfaceSubtle }]}>
                  <AnimatedView style={[styles.progress, { width: progress.interpolate({inputRange: [0,1],outputRange: ['50%','100%']}) }]} />
                </View>
                <Text style={[typography.caption, muted]}>{page ? '2 / 2' : '1 / 2'}</Text>
              </View>
              <AnimatedView style={{ opacity: slide, transform: [{ translateX: slide.interpolate({ inputRange: [0,1], outputRange: [page ? 20 : -20,0] }) }] }}>
                {page === 0 ? (
                  <>
                    <Text accessibilityRole="header" style={[styles.title, text]}>Bạn tập ở mức nào?</Text>
                    <View style={styles.levels}>
                      {EXPERIENCE_OPTIONS.map(({ value, label }, i) => {
                        const selected = trainingExperienceLevel === value;
                        return (
                          <Pressable key={value} testID={'experience-chip-' + value} accessibilityRole="button"
                            accessibilityLabel={label} accessibilityState={{ selected }} disabled={isSubmitting}
                            onPress={() => changeLevel(value)} style={({pressed}) => [styles.level, option(selected), pressed && styles.pressed]}>
                            <View style={[styles.icon, { backgroundColor: iconColors[i][0] }]}>
                              <WelcomeIcon name={value} color={iconColors[i][1]} />
                            </View>
                            <Text style={[styles.label, styles.fill, selected ? { color: accent } : text]}>{label}</Text>
                            <AnimatedView style={[styles.radio, { borderColor: theme.border }, selected && styles.checked,
                              { transform: [{ scale: selected ? pop : 1 }] }]}>
                              {selected && <WelcomeIcon name="check" color={colors.neutral[0]} />}
                            </AnimatedView>
                          </Pressable>
                        );
                      })}
                    </View>
                    <TrainingPeriodFields years={years} trainingExperienceMonths={trainingExperienceMonths}
                      changePeriod={changePeriod} isSubmitting={isSubmitting} isDark={isDark} />
                    <Text style={[typography.caption, muted, { marginTop: 12 }]}>
                      Trình độ giúp gợi ý bài tập. Hạng GymStar tính theo ngày tập đã xác nhận.
                    </Text>
                  </>
                ) : page === 1 ? (
                  <>
                    <Text accessibilityRole="header" style={[styles.title, text]}>Thông tin cá nhân</Text>
                    <Text style={[styles.caption, muted]}>Bạn có thể bỏ trống cả hai mục.</Text>
                    <DateInputField testID="dob-input" clearTestID="dob-clear-button" label="Ngày sinh"
                      placeholder="Chọn ngày sinh" accessibilityLabel="Ngày sinh" accessibilityHint="Mở lịch để chọn ngày sinh của bạn"
                      value={dateOfBirth} onChange={date => { setDateOfBirth(date); setFieldErrors({}); }}
                      allowClear maxDate={getTodayDateOnly(user?.timezone)} initialBrowseDate="1995-06-15"
                      disabled={isSubmitting} error={fieldErrors.dateOfBirth} sessionKey={user?.id ?? 'onboarding'} />
                    <Text style={[styles.note, muted]}>Bạn bè trên GymStar có thể xem ngày sinh và số tháng bạn đã tập.</Text>
                    <Text style={[styles.label, text]}>Giới tính</Text>
                    <View style={styles.chips}>
                      {genderOptions.map(({ value, label }) => (
                        <Pressable key={value} testID={'gender-chip-' + value} accessibilityRole="button" accessibilityState={{ selected: gender === value }}
                          disabled={isSubmitting} onPress={() => setGender(gender === value ? null : value)}
                          style={[styles.chip, option(gender === value), value === 'PREFER_NOT_TO_SAY' && styles.wide]}>
                          <Text style={[styles.chipText, text, gender === value && {color: accent, fontWeight: '700'}]}>
                            {value === 'PREFER_NOT_TO_SAY' ? 'Không tiết lộ' : label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : <Text style={[styles.title, text]} accessibilityLiveRegion="polite">Đã lưu hồ sơ của bạn</Text>}
              </AnimatedView>
              {!!message && <Text accessibilityRole="alert" style={[styles.error, { color: theme.dangerText }]}>{message}</Text>}
              {page !== 2 && (
                <View style={[styles.row, styles.actions]}>
                  {page === 1 && <Pressable testID="back-step" accessibilityRole="button" accessibilityLabel="Quay lại"
                    disabled={isSubmitting} onPress={() => moveTo(0)} style={[styles.back, { backgroundColor: theme.surfaceSubtle }]}>
                    <WelcomeIcon name="back" color={theme.textPrimary} />
                  </Pressable>}
                  <Pressable testID={page ? 'submit-button' : 'next-step'} accessibilityRole="button"
                    accessibilityState={{ busy: isSubmitting, disabled: isSubmitting }} disabled={isSubmitting}
                    onPress={page ? () => submitProfile() : next}
                    style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
                    {isSubmitting ? <ActivityIndicator color={colors.neutral[0]} /> : <>
                      <Text style={styles.buttonText}>{page ? 'Hoàn tất' : 'Tiếp tục'}</Text>
                      <WelcomeIcon name="next" color={colors.neutral[0]} />
                    </>}
                  </Pressable>
                </View>
              )}
            </View>
          </View>
          {page !== 2 && <Pressable accessibilityRole="button" disabled={isSubmitting} testID="logout-button" onPress={handleLogout} style={styles.tap}>
            <Text style={[typography.bodySmall, muted]}>Đăng xuất</Text>
          </Pressable>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const iconColors = [
  [colors.success[100], colors.success[600]],
  [colors.brand[100], colors.brand[700]],
  [colors.dashboard.energySoft, colors.dashboard.trendEnergy],
];
const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 12 },
  card: { width: '100%', maxWidth: 410, borderRadius: 30, overflow: 'hidden', boxShadow: '0 10px 34px #25175012' },
  header: { paddingHorizontal: '6%', paddingTop: 12, minHeight: 205, paddingBottom: 48, backgroundColor: colors.brand[700] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  hello: { marginTop: 24, width: '55%', gap: 4 },
  greeting: { ...typography.display, letterSpacing: -1, color: colors.neutral[0] },
  line: { ...typography.bodySmall, color: colors.brand[50] },
  tap: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  later: { ...typography.label, color: colors.neutral[0] },
  sheet: { paddingHorizontal: '6%', paddingTop: 18, paddingBottom: 24, marginTop: -26, borderTopLeftRadius: 27, borderTopRightRadius: 27 },
  track: { flex: 1, height: 5, borderRadius: 6 },
  progress: { height: 5, borderRadius: 6, backgroundColor: colors.brand[600] },
  title: { ...typography.h2, letterSpacing: -.6, marginTop: 17, marginBottom: 14 },
  levels: { gap: 9 },
  level: { flexDirection: 'row', alignItems: 'center', padding: 10, paddingRight: 15, gap: 13, borderRadius: 17, borderWidth: 1.5 },
  label: { ...typography.label, fontSize: 15, lineHeight: 21 },
  icon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.brand[600], backgroundColor: colors.brand[600] },
  chips: { flexDirection: 'row', gap: 6, marginTop: 10 },
  chip: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  wide: { flex: 2.15 },
  chipText: { ...typography.bodySmall, fontSize: 13, fontWeight: '500', textAlign: 'center' },
  caption: { ...typography.bodySmall, marginTop: -5, marginBottom: 22 },
  note: { ...typography.caption, lineHeight: 19, marginVertical: 16 },
  actions: { marginTop: 24 },
  back: { width: 54, height: 54, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  primary: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 54,
    borderRadius: 17, backgroundColor: colors.brand[600], boxShadow: '0 6px 14px #6146ce30' },
  pressed: { transform: [{ scale: .97 }] },
  buttonText: { ...typography.body, fontWeight: '600', color: colors.neutral[0] },
  error: { ...typography.bodySmall, marginTop: 12 },
});
