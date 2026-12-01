import React from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { lightSemanticColors } from '../tokens/colors';
import { layout } from '../tokens/spacing';

/** Full-screen detail/editor modal; the existing Modal owns close and lifecycle. */
export function ModalSurface({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return <SafeAreaView testID={testID} style={[styles.screen, style]}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.content}>{children}</KeyboardAvoidingView>
  </SafeAreaView>;
}

/** Centers an existing card within the safe area above the keyboard. */
export function KeyboardSafeOverlay({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
    <SafeAreaView style={[styles.fill, style]}>{children}</SafeAreaView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { flex: 1, backgroundColor: lightSemanticColors.canvas },
  content: { flex: 1, width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center' },
});
