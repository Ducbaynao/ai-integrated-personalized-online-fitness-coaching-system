import { ChangeCue } from '@/design-system/ChangeCue';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { AppIcon } from '@/design-system/components/AppIcon';
import { GymStarLogo } from '@/design-system/components/GymStarLogo';
import React, { useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { authApi } from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import { getAuthErrorMessage } from '@/features/auth/authMessages';
import { colors, getSemanticColors, semanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { fontFamily, typography } from '@/design-system/tokens/typography';

export function VerifyEmailScreen({ resetPassword = false }: { resetPassword?: boolean }) {
  const router = useRouter();
  const params = useLocalSearchParams<{
    registeredEmail?: string;
    requestedAt?: string;
    resume?: string;
  }>();

  const { confirmEmail, resendVerification } = useAuth();
  const isDark = useColorScheme() === 'dark';

  const [otp, setOtp] = useState('');
  const [focused, setFocused] = useState(false);
  const [editingEmail, setEditingEmail] = useState(resetPassword || !params.registeredEmail);
  const [grant, setGrant] = useState<string | null>(null);
  const requesting = resetPassword && editingEmail;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [email, setEmail] = useState(params.registeredEmail || '');
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState(params.resume === 'retry'
    ? 'Không thể yêu cầu mã. Hãy nhấn Gửi lại mã xác minh.'
    : params.resume === '1' ? 'Tài khoản chưa được kích hoạt. Nếu vừa nhận mã, hãy dùng mã mới nhất trong email.' : '');
  const [requestedAt, setRequestedAt] = useState(Number(params.requestedAt) || 0);
  const [now, setNow] = useState(Date.now);
  const elapsed = Math.max(0, Math.floor((now - requestedAt) / 1000));
  const remaining = Math.max(0, 60 - elapsed);
  const expiry = Math.max(0, 300 - elapsed);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const disabled = isSubmitting || resending || otp.length !== 6 || !validEmail;

  const counting = expiry > 0 && !isSuccess && !grant;
  const restartReset = React.useCallback(() => {
    setGrant(null);
    setOtp('');
    setEditingEmail(true);
    setRequestedAt(0);
    setErrorMessage('Phiên đặt lại mật khẩu đã hết hạn. Hãy yêu cầu mã mới.');
  }, []);

  React.useEffect(() => {
    if (!grant) return;
    const timeout = setTimeout(restartReset, 300_000);
    return () => clearTimeout(timeout);
  }, [grant, restartReset]);

  React.useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  const handleResend = async () => {
    if (resending || isSubmitting || remaining) return;
    setNotice('');
    if (!validEmail) {
      setErrorMessage('Vui lòng nhập đúng địa chỉ email đã đăng ký.');
      return;
    }
    setErrorMessage(null);
    setResending(true);
    try {
      if (resetPassword) await authApi.requestPasswordReset(email.trim());
      else await resendVerification(email.trim());
      const stamp = Date.now();
      setNow(stamp);
      setRequestedAt(stamp);
      setEditingEmail(false);
      setOtp('');
      setNotice(resetPassword
        ? 'Nếu email thuộc tài khoản đã kích hoạt, hãy kiểm tra hộp thư và thư rác. Tối đa 5 mã mỗi giờ.'
        : 'Nếu tài khoản đang chờ xác minh và chưa vượt giới hạn, hãy kiểm tra hộp thư và thư rác. Tối đa 5 mã mỗi giờ.');
    } catch {
      setErrorMessage('Không thể yêu cầu mã. Vui lòng thử lại sau.');
    } finally {
      setResending(false);
    }
  };

  const handleVerify = async () => {
    if (disabled) return;
    setNotice('');
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      if (resetPassword) {
        const resetToken = await authApi.verifyResetCode(email.trim(), otp);
        setGrant(resetToken);
      } else {
        await confirmEmail(email.trim(), otp);
        setIsSuccess(true);
      }
      setOtp('');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(
          getAuthErrorMessage(err, 'Xác minh thất bại. Mã có thể đã hết hạn hoặc đã được sử dụng.')
        );
      } else {
        setErrorMessage('Đã xảy ra lỗi ngoài dự kiến. Vui lòng thử lại.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const savePassword = async (password: string) => {
    if (!grant || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await authApi.resetPassword(email.trim(), grant, password);
      setGrant(null);
      setErrorMessage(null);
      setIsSuccess(true);
    } catch (err) {
      if (err instanceof ApiError && err.errorResponse?.errorCode === 'INVALID_OR_EXPIRED_TOKEN') {
        restartReset();
      } else {
        setErrorMessage(getAuthErrorMessage(err, 'Không thể đặt lại mật khẩu. Vui lòng thử lại.'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const themeColors = getSemanticColors(isDark);
  const bg = themeColors.canvas;
  const cardBg = themeColors.surface;
  const textColor = themeColors.textPrimary;
  const subtextColor = themeColors.textSecondary;
  const borderColor = themeColors.border;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
          <GymStarLogo />
          {resetPassword && !isSuccess && (
            <Text style={[styles.step, { color: themeColors.primary }]}>
              BƯỚC {requesting ? 1 : grant ? 3 : 2} / 3
            </Text>
          )}
          <Text style={[styles.title, { color: textColor }]}>
            {requesting && !isSuccess ? 'Quên mật khẩu?' : resetPassword && (grant || isSuccess)
              ? 'Đặt lại mật khẩu' : 'Xác minh email'}
          </Text>
          {!isSuccess && (
            <Text style={[styles.subtitle, { color: subtextColor }]}>
              {requesting ? 'Nhập email đã đăng ký để nhận mã đặt lại mật khẩu.'
                : grant ? 'Email đã được xác minh. Bạn có 5 phút để đặt mật khẩu mới.'
                : resetPassword ? 'Nhập mã 6 chữ số trong email đặt lại mật khẩu.'
                : 'Nhập mã gồm 6 chữ số từ email mới nhất để kích hoạt tài khoản.'}
            </Text>
          )}

          {errorMessage && (
            <View
              style={styles.errorBanner}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite">
              <Text style={styles.errorBannerText}>{errorMessage}</Text>
            </View>
          )}

          {isSuccess ? (
            <View style={styles.successContainer}>
              <View
                style={styles.successBanner}
                accessibilityRole="summary"
                accessibilityLiveRegion="polite">
                <Text style={styles.successBannerText}>
                  {resetPassword
                    ? 'Đã đổi mật khẩu và đăng xuất các phiên cũ. Hãy đăng nhập bằng mật khẩu mới.'
                    : 'Email đã được xác minh thành công. Bạn có thể đăng nhập ngay bây giờ.'}
                </Text>
              </View>

              <Pressable
                testID="go-to-sign-in-button"
                accessibilityRole="button"
                accessibilityLabel="Tiếp tục đến màn hình đăng nhập"
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: pressed
                      ? themeColors.primaryPressed
                      : themeColors.primary,
                  },
                ]}
                onPress={() => router.replace('/(auth)/sign-in')}>
                <Text style={styles.buttonText}>Tiếp tục đăng nhập</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {grant ? (
                <NewPasswordForm busy={isSubmitting} save={savePassword} />
              ) : (
                <>
                  <View style={styles.inputGroup}>
                    {editingEmail ? (
                      <TextInput
                        testID="resend-email"
                        accessibilityLabel="Email đã đăng ký"
                        placeholder="Email đã đăng ký"
                        placeholderTextColor={subtextColor}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={320}
                        style={[styles.input, { color: textColor, borderColor, minHeight: layout.minimumTouchTarget }]}
                        editable={!resending && !isSubmitting}
                        value={email}
                        onChangeText={(value) => {
                          setEmail(value);
                          setRequestedAt(0);
                          setOtp('');
                          setNotice('');
                          setErrorMessage(null);
                        }}
                      />
                    ) : (
                      <Pressable accessibilityRole="button" disabled={resending || isSubmitting}
                        onPress={() => {
                          setEditingEmail(true);
                          setOtp('');
                          setNotice('');
                          setErrorMessage(null);
                        }} style={styles.address}>
                        <Text style={[styles.label, { color: textColor, flex: 1 }]}>{email.trim()}</Text>
                        <Text style={[styles.linkTextBold, { color: themeColors.primary }]}>Thay đổi</Text>
                      </Pressable>
                    )}
                  </View>
                  {requesting ? (
                    <Pressable testID="request-reset" accessibilityRole="button"
                      disabled={resending || !!remaining} onPress={handleResend}
                      style={[styles.primaryButton, { backgroundColor: remaining ? colors.brand[300] : themeColors.primary }]}>
                      <Text style={styles.buttonText}>
                        {resending ? 'Đang yêu cầu…' : remaining ? `Gửi lại sau ${remaining}s` : 'Gửi mã OTP'}
                      </Text>
                    </Pressable>
                  ) : (
                    <>
                      <Text style={[styles.label, { color: textColor }]}>Mã xác minh</Text>
                      <View style={styles.codeRow}>
                        {Array.from({ length: 6 }, (_, index) => (
                          <View key={index} pointerEvents="none" accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                            style={[styles.cell, {
                              backgroundColor: bg,
                              borderColor: focused && index === Math.min(otp.length, 5) ? themeColors.primary : borderColor,
                            }]}>
                            <ChangeCue kind="select" value={!!otp[index]}><Text maxFontSizeMultiplier={1.4} style={[styles.digit, { color: textColor }]}>{otp[index]}</Text></ChangeCue>
                          </View>
                        ))}
                        <TextInput
                          testID="token-input"
                          accessibilityLabel="Mã xác minh"
                          accessibilityHint="Nhập hoặc dán 6 chữ số từ email mới nhất"
                          style={[StyleSheet.absoluteFill, { color: 'transparent', fontSize: 20 }]}
                          keyboardType="number-pad"
                          autoComplete="one-time-code"
                          autoCorrect={false}
                          caretHidden
                          selection={{ start: otp.length, end: otp.length }}
                          onFocus={() => setFocused(true)}
                          onBlur={() => setFocused(false)}
                          value={otp}
                          onChangeText={(value) => {
                            setOtp(value.replace(/[^0-9]/g, '').slice(0, 6));
                            setErrorMessage(null);
                          }}
                          editable={!isSubmitting && !resending}
                        />
                      </View>
                      <Text style={[styles.timer, { color: subtextColor }]}>
                        {expiry
                          ? `Thời gian còn lại · 0${Math.floor(expiry / 60)}:${String(expiry % 60).padStart(2, '0')}`
                          : requestedAt ? 'Đã hết 5 phút. Hãy yêu cầu mã mới.' : 'Mã có hiệu lực trong 5 phút.'}
                      </Text>

                      <Pressable
                        testID="submit-verify"
                        accessibilityRole="button"
                        accessibilityLabel="Xác nhận mã xác minh"
                        accessibilityState={{ disabled, busy: isSubmitting }}
                        style={({ pressed }) => [
                          styles.primaryButton,
                          {
                            backgroundColor: disabled
                              ? colors.brand[300]
                              : pressed
                              ? themeColors.primaryPressed
                              : themeColors.primary,
                          },
                        ]}
                        onPress={handleVerify}
                        disabled={disabled}>
                        {isSubmitting ? (
                          <ActivityIndicator color={themeColors.textOnPrimary} />
                        ) : (
                          <Text style={styles.buttonText}>Xác nhận</Text>
                        )}
                      </Pressable>

                      <Pressable
                        testID="resend-code"
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !!remaining || resending || isSubmitting, busy: resending }}
                        disabled={!!remaining || resending || isSubmitting}
                        style={styles.linkButton}
                        onPress={handleResend}>
                        <Text style={[styles.linkText, styles.linkTextBold, { color: remaining ? subtextColor : themeColors.primary }]}>
                          {resending ? 'Đang yêu cầu…' : remaining ? `Gửi lại mã sau ${remaining}s` : 'Gửi lại mã xác minh'}
                        </Text>
                      </Pressable>
                    </>
                  )}
                  {!!notice && (
                    <Text accessibilityLiveRegion="polite" style={[styles.infoBanner, styles.infoBannerText]}>
                      {notice}
                    </Text>
                  )}
                </>
              )}
              <View style={styles.footerLinks}>
                <Pressable
                  testID="back-to-sign-in"
                  accessibilityRole="link"
                  accessibilityLabel="Quay lại đăng nhập"
                  onPress={() => router.replace('/(auth)/sign-in')}
                  style={styles.linkButton}
                  disabled={isSubmitting}>
                  <Text style={styles.linkText}>
                    Quay lại <Text style={styles.linkTextBold}>Đăng nhập</Text>
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function NewPasswordForm({ busy, save }: { busy: boolean; save: (value: string) => Promise<void> }) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const disabled = busy || !password || !repeat;
  const submit = async () => {
    if (disabled) return;
    if (!password.trim() || password.length < 8 || password.length > 128) {
      setError('Mật khẩu cần từ 8 đến 128 ký tự.');
    } else if (password !== repeat) {
      setError('Hai mật khẩu chưa trùng khớp.');
    } else {
      setError('');
      await save(password);
    }
  };
  return (
    <View style={styles.passwordFields}>
      <PasswordField id="new-password" label="Mật khẩu mới" value={password} busy={busy}
        change={value => { setPassword(value); setError(''); }} />
      <PasswordField id="repeat-password" label="Nhập lại mật khẩu mới" value={repeat} busy={busy}
        change={value => { setRepeat(value); setError(''); }} />
      {!!error && <Text accessibilityRole="alert" style={styles.errorBannerText}>{error}</Text>}
      <Pressable testID="submit-password" accessibilityRole="button" accessibilityLabel="Đặt lại mật khẩu"
        disabled={disabled} accessibilityState={{ disabled, busy }} onPress={submit}
        style={[styles.primaryButton, { backgroundColor: disabled ? colors.brand[300] : theme.primary }]}>
        {busy ? <ActivityIndicator color={theme.textOnPrimary} />
          : <Text style={styles.buttonText}>Đặt lại mật khẩu</Text>}
      </Pressable>
    </View>
  );
}

function PasswordField({ id, label, value, busy, change }: {
  id: string; label: string; value: string; busy: boolean; change: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return (
    <View>
      <Text style={[styles.label, { color: theme.textPrimary }]}>{label}</Text>
      <View style={styles.passwordRow}>
        <TextInput testID={id} accessibilityLabel={label} placeholderTextColor={theme.textSecondary}
          placeholder={id === 'new-password' ? 'Ít nhất 8 ký tự' : 'Nhập lại mật khẩu'}
          secureTextEntry={!visible} autoComplete="new-password" autoCapitalize="none" autoCorrect={false}
          maxLength={128} editable={!busy} value={value} onChangeText={change}
          style={[styles.input, { color: theme.textPrimary, borderColor: theme.border, paddingRight: 48 }]} />
        <Pressable accessibilityRole="button" style={styles.eye} onPress={() => setVisible(!visible)}
          accessibilityLabel={`${visible ? 'Ẩn' : 'Hiện'} ${label.toLowerCase()}`}>
          <AppIcon name={visible ? 'hidePassword' : 'showPassword'} size={21} color={theme.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { ...typography.label, letterSpacing: 1, marginVertical: spacing.sm },
  passwordRow: { justifyContent: 'center' },
  eye: { position: 'absolute', right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: layout.mobileScreenPadding,
  },
  card: {
    maxWidth: 468, width: '100%', alignSelf: 'center',
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
  },
  title: {
    ...typography.h2,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.bodySmall,
    marginBottom: spacing.xl,
  },
  address: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: layout.minimumTouchTarget },
  codeRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  cell: {
    flex: 1, minHeight: 54, borderRadius: radius.md, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  digit: { ...typography.h2, fontSize: 24, fontVariant: ['tabular-nums'] },
  timer: { ...typography.bodySmall, textAlign: 'center', marginVertical: spacing.md },
  inputGroup: {
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.label,
    marginBottom: spacing.xs,
  },
  passwordFields: { gap: spacing.sm, marginBottom: spacing.sm },
  input: {
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.body,
    textAlignVertical: 'center',
  },
  infoBanner: {
    backgroundColor: colors.brand[50],
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  infoBannerText: {
    ...typography.bodySmall,
    color: colors.brand[700],
  },
  errorBanner: {
    backgroundColor: semanticColors.dangerSurface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  errorBannerText: {
    ...typography.bodySmall,
    color: semanticColors.dangerText,
  },
  successContainer: {
    gap: spacing.lg,
  },
  successBanner: {
    backgroundColor: semanticColors.successSurface,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  successBannerText: {
    ...typography.bodySmall,
    color: semanticColors.successText,
  },
  primaryButton: {
    minHeight: layout.minimumTouchTarget,
    borderRadius: radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  buttonText: {
    ...typography.label,
    color: semanticColors.textOnPrimary,
  },
  footerLinks: {
    alignItems: 'center',
  },
  linkButton: {
    minHeight: layout.minimumTouchTarget,
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  linkText: {
    ...typography.bodySmall,
    color: semanticColors.textSecondary,
    textAlign: 'center',
  },
  linkTextBold: {
    color: colors.brand[600],
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
});
