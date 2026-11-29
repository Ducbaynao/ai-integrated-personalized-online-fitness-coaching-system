import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';

export function StudentChatbotTabScreen() {
  const router = useRouter();

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView
        testID="student-chatbot-tab-screen"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
        ]}
      >
        <View style={[styles.content, { maxWidth: layout.mobileContentMaxWidth }]}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>TRỢ LÝ THỂ HÌNH</Text>
            <Text accessibilityRole="header" style={styles.title}>
              Chatbot
            </Text>
            <Text style={styles.subtitle}>
              Tra cứu kiến thức thể hình có nguồn và sử dụng các công cụ hỗ trợ AI được cấp quyền.
            </Text>
          </View>

          <AppCard isDark title="Hỏi đáp kiến thức thể hình (AI)" icon="knowledge">
            <Text style={styles.darkSub}>
              Đặt câu hỏi về kỹ thuật tập luyện, phục hồi và nguyên tắc an toàn qua hệ thống tri thức đã duyệt.
            </Text>
            <AppButton
              testID="chatbot-open-ai-knowledge"
              label="Mở hỏi đáp kiến thức AI"
              icon="chatbot"
              onPress={() => router.push('/ai-knowledge' as never)}
            />
          </AppCard>

          <NavigationAction
            title="Tóm tắt tiến độ (AI)"
            description="Xem tổng hợp tiến độ dựa trên dữ liệu đã ghi nhận."
            accessibilityLabel="Xem tóm tắt tiến độ AI"
            icon="summary"
            onPress={() => router.push('/progress-summary' as never)}
          />
          <NavigationAction
            title="Phân tích món ăn bằng văn bản"
            description="Ước lượng món ăn để xem trước và tự xác nhận vào nhật ký."
            accessibilityLabel="Mở phân tích món ăn bằng văn bản"
            icon="nutrition"
            onPress={() => router.push('/nutrition/food-analysis' as never)}
          />
          <NavigationAction
            title="Đề xuất kế hoạch tập luyện"
            description="Tạo đề xuất giáo án từ kế hoạch hoặc công cụ AI."
            accessibilityLabel="Mở kế hoạch tập luyện"
            icon="workout"
            onPress={() => router.push('/workout-plans' as never)}
          />
        </View>
      </ScrollView>

      <StudentBottomNav activeTab="chatbot" variant="dark" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  scrollContent: { padding: layout.mobileScreenPadding, alignItems: 'center' },
  content: { width: '100%', gap: spacing.lg },
  header: { gap: 4, marginTop: spacing.xs },
  eyebrow: {
    fontFamily: fontFamily.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.5,
    color: '#A38AE8',
  },
  title: { ...typography.h1, color: '#FFFFFF' },
  subtitle: { ...typography.bodySmall, color: '#B0B0BC' },
  darkSub: { ...typography.bodySmall, color: '#C8C8D2' },
});
