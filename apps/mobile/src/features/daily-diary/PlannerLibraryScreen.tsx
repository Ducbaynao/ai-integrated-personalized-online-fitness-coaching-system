import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Href, usePreventRemove, useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { iconSize, layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { screenBack } from '@/features/shared/screenBack';
import { usePlannerSession } from './PlannerSession';
import { PlannerDayEditor } from './components/PlannerDayEditor';
import { PlannerLibraryContent, usePlannerLibrary } from './components/PlannerLibrary';

const PERSONALIZE_ROUTE = '/(app)/(tabs)/personalize' as Href;

export function PlannerLibraryScreen() {
  const router = useRouter();
  const session = usePlannerSession();

  const controller = usePlannerLibrary({
    onApplied: (month, affectedMonths, appliedStartDate) => {
      session?.applyCompleted(month, affectedMonths, appliedStartDate);
      screenBack(router, PERSONALIZE_ROUTE);
    },
  });

  const [dragging, setDragging] = useState(false);
  const cancelDragRef = useRef<(() => void) | null>(null);

  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (controller.savedNotice && !controller.detail) scroll.current?.scrollTo?.({ y: 0, animated: false });
  }, [controller.savedNotice, controller.detail]);
  const hasDetail = Boolean(controller.detail);
  const hasDayEditor = Boolean(controller.editorProps);
  const { back, isScopeLive } = controller;

  const handleBack = useCallback(() => {
    if (dragging) {
      cancelDragRef.current?.();
      return;
    }
    if (hasDetail || controller.applyConfirm) {
      back();
      return;
    }
    screenBack(router, PERSONALIZE_ROUTE);
  }, [dragging, hasDetail, controller.applyConfirm, back, router]);

  usePreventRemove(hasDetail || Boolean(controller.applyConfirm) || dragging, ({ repeat }) => {
    if (dragging) {
      cancelDragRef.current?.();
      return;
    }
    if (!isScopeLive()) {
      repeat();
      return;
    }
    handleBack();
  });

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler?.addEventListener?.('hardwareBackPress', () => {
      if (dragging) {
        cancelDragRef.current?.();
        return true;
      }
      if (hasDayEditor || (!hasDetail && router.canGoBack?.())) return false;
      handleBack();
      return true;
    });
    return () => subscription?.remove?.();
  }, [dragging, hasDayEditor, hasDetail, handleBack, router]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View testID="planner-library-header" style={styles.header}>
        <Pressable
          testID="planner-library-back"
          accessibilityRole="button"
          accessibilityLabel={hasDetail ? 'Quay lại Kho giáo án' : 'Quay lại Cá nhân hóa'}
          onPress={handleBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
        >
          <AppIcon name="back" size={iconSize.medium} color={palette.textPrimary} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>{controller.editing ? (controller.detail?.version === 0 ? 'Tạo giáo án' : 'Chỉnh sửa giáo án') : controller.selectedStudent || controller.activeCapability === 'TRAINER' ? 'Kho giáo án cá nhân' : 'Kho giáo án'}</Text>
        {dragging ? <View testID="planner-library-header-shade" pointerEvents="none" style={styles.headerShade} /> : null}
      </View>
      <ScrollView
        ref={scroll}
        testID="planner-library-screen"
        scrollEnabled={!dragging}
        style={styles.scrollView}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.content}>
          <PlannerLibraryContent
            controller={controller}
            onDraggingChange={setDragging}
            cancelDragRef={cancelDragRef}
          />
        </View>
      </ScrollView>
      {controller.editorProps ? <PlannerDayEditor {...controller.editorProps} /> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    width: '100%',
    maxWidth: layout.prototypeContentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    backgroundColor: palette.surface,
  },
  backButton: {
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonPressed: {
    backgroundColor: palette.surfaceSubtle,
  },
  headerShade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#25203845',
  },
  title: { ...typography.h2, color: palette.textPrimary, flex: 1 },
  scrollView: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: 'center', paddingBottom: spacing.xl },
  content: { flexGrow: 1, width: '100%', maxWidth: layout.prototypeContentMaxWidth, padding: layout.mobileScreenPadding },
});
