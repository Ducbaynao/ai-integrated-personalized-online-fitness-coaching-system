import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { useLoginTransition } from './LoginTransition';
import { GymStarLogo } from '@/design-system/components/GymStarLogo';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useState } from 'react';
import { useWindowDimensions, Keyboard, Platform, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { getAuthErrorMessage, localizeFieldErrors } from '@/features/auth/authMessages';
import { colors, getSemanticColors, semanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { fontFamily, typography } from '@/design-system/tokens/typography';

export function SignInScreen() {
  const compact = useWindowDimensions().height < 700;
  const router = useRouter();
  const { login, sessionNotice, resendVerification } = useAuth();
  const isDark = useColorScheme() === 'dark';

  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const transition = useLoginTransition();
  const logo = React.useRef<React.ComponentRef<typeof View>>(null);
  const submitting = React.useRef(false);
  const handleSignIn = async () => {
    if (submitting.current) return;

    // Client validation
    const errors: Record<string, string> = {};
    if (!email.trim()) {
      errors.email = 'Vui lòng nhập email.';
    } else if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
      errors.email = 'Email cần có dạng ten@example.com.';
    }
    if (!password) {
      errors.password = 'Vui lòng nhập mật khẩu.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setErrorMessage(null);
    submitting.current = true;
    setIsSubmitting(true);

    try {
      const origin: { current: { x:number; y:number; size:number } | null } = { current:null };
      logo.current?.measureInWindow?.((x,y,w,h) => {
        if (w > 0 && h > 0 && y >= 0) origin.current = { x:x+w/2, y:y+h/2, size:w };
      });
      Keyboard.dismiss();
      const result = await login({
        email: email.trim(),
        password,
        deviceName: Platform.OS === 'android' ? 'Android Device' : 'iOS Device',
      });
      // The auth guard owns navigation. Only an explicit successful login starts the visual transition.
      if (result?.user) transition?.begin(result.user, origin.current);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errorResponse?.errorCode === 'EMAIL_VERIFICATION_REQUIRED') {
          setPassword('');
          const registeredEmail = email.trim();
          try {
            await resendVerification(registeredEmail);
            router.replace({ pathname: '/(auth)/verify-email', params: { registeredEmail, resume: '1' } });
          } catch {
            router.replace({ pathname: '/(auth)/verify-email', params: { registeredEmail, resume: 'retry' } });
          }
          return;
        }
        if (err.errorResponse?.fieldErrors && err.errorResponse.fieldErrors.length > 0) {
          setFieldErrors(localizeFieldErrors(err.errorResponse.fieldErrors));
        }
        setErrorMessage(getAuthErrorMessage(err, 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.'));
      } else {
        setErrorMessage('Đã xảy ra lỗi ngoài dự kiến. Vui lòng thử lại.');
      }
    } finally {
      submitting.current = false;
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
        contentContainerStyle={[styles.scrollContent, compact && {paddingVertical: 8}]}
        keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: compact ? 10 : 24 }}>
          <GymStarLogo markRef={logo} variant={compact ? 'horizontal' : 'stacked'} size={compact ? 32 : 78} />
        </View>
        <View style={[styles.card, { backgroundColor: cardBg, borderColor }, compact && {paddingVertical: 12}]}>
          <Text style={[styles.title, { color: textColor }]}>Chào mừng bạn trở lại</Text>
          <Text style={[styles.subtitle, { color: subtextColor }, compact && {marginBottom: 10}]}>
            Tiếp tục hành trình tập luyện
          </Text>

          {sessionNotice && !errorMessage ? (
            <View
              testID="session-notice"
              style={[styles.infoBanner, { backgroundColor: themeColors.warningSurface }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite">
              <Text style={[styles.infoBannerText, { color: themeColors.warningText }]}>
                {sessionNotice}
              </Text>
            </View>
          ) : null}

          {errorMessage && (
            <View
              style={styles.errorBanner}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite">
              <Text style={styles.errorBannerText}>{errorMessage}</Text>
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: textColor }]}>Email</Text>
            <TextInput
              testID="email-input"
              accessibilityLabel="Email"
              accessibilityHint="Nhập địa chỉ email của bạn"
              aria-invalid={!!fieldErrors.email}
              style={[
                styles.input,
                { color: textColor, borderColor: fieldErrors.email ? themeColors.dangerText : borderColor },
              ]}
              placeholder="bạn@example.com"
              placeholderTextColor={subtextColor}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: '' }));
                }
              }}
              editable={!isSubmitting}
            />
            {!!fieldErrors.email && (
              <Text style={styles.fieldErrorText}>{fieldErrors.email}</Text>
            )}
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: textColor }]}>Mật khẩu</Text>
            <View style={{justifyContent:'center'}}>
            <TextInput
              testID="password-input"
              accessibilityLabel="Mật khẩu"
              accessibilityHint="Nhập mật khẩu của bạn"
              aria-invalid={!!fieldErrors.password}
              style={[
                styles.input,
                { paddingRight: 48, color: textColor, borderColor: fieldErrors.password ? themeColors.dangerText : borderColor },
              ]}
              placeholder="••••••••"
              placeholderTextColor={subtextColor}
              secureTextEntry={!showPassword}
              autoComplete="current-password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: '' }));
                }
              }}
              editable={!isSubmitting}
            />
            <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onPress={() => setShowPassword(value => !value)} style={{position:'absolute',right:0,width:44,height:44,alignItems:'center',justifyContent:'center'}}>
              <AppIcon name={showPassword ? 'hidePassword' : 'showPassword'} size={21} color={subtextColor} />
            </Pressable>
            </View>
            {!!fieldErrors.password && (
              <Text style={styles.fieldErrorText}>{fieldErrors.password}</Text>
            )}
          </View>

          <Pressable
            testID="link-to-forgot-password"
            accessibilityRole="link"
            onPress={() => {
              setPassword('');
              router.push({ pathname: '/(auth)/forgot-password', params: { registeredEmail: email.trim() } });
            }}
            style={[styles.linkButton, { alignSelf: 'flex-end' }]}
            disabled={isSubmitting}>
            <Text style={[styles.linkText, styles.linkTextBold, { color: themeColors.primary }]}>Quên mật khẩu?</Text>
          </Pressable>

          <Pressable
            testID="submit-sign-in"
            accessibilityRole="button"
            accessibilityLabel="Đăng nhập"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            style={({ pressed }) => [
              styles.primaryButton,
              {
                backgroundColor: isSubmitting
                  ? colors.brand[300]
                  : pressed
                  ? themeColors.primaryPressed
                  : themeColors.primary,
              },
            ]}
            onPress={handleSignIn}
            disabled={isSubmitting}>
            {isSubmitting ? (
              <ActivityIndicator color={themeColors.textOnPrimary} />
            ) : (
              <Text style={styles.buttonText}>Đăng nhập</Text>
            )}
          </Pressable>

          <View style={styles.footerLinks}>
            <Pressable
              testID="link-to-register"
              accessibilityRole="link"
              accessibilityLabel="Chưa có tài khoản? Đăng ký"
              onPress={() => router.push('/(auth)/register')}
              style={styles.linkButton}
              disabled={isSubmitting}>
              <Text style={styles.linkText}>
                {'Chưa có tài khoản? '}
                <Text style={styles.linkTextBold}>Đăng ký</Text>
              </Text>
            </Pressable>

          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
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
  inputGroup: {
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.label,
    marginBottom: spacing.xs,
  },
  input: {
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    ...typography.body,
  },
  fieldErrorText: {
    ...typography.caption,
    color: semanticColors.dangerText,
    marginTop: spacing.xxs,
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
  infoBanner: {
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  infoBannerText: {
    ...typography.bodySmall,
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
    gap: spacing.sm,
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
