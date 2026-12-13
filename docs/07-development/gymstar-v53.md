# GymStar v5.3 · QA và rà soát giao diện

## Quyết định và bằng chứng

- Lịch tập dùng quyền theo quan hệ. Khi API kế hoạch hiện hành trả 404 WORKOUT_PLAN_NOT_FOUND, kiểm tra danh sách để phân biệt bản nháp, tạm dừng và chưa có kế hoạch. Chỉ hiện thao tác tạo khi có MANAGE. 403 vẫn đóng quyền truy cập.
- Đối chiếu API của 5 học viên ở bản cơ sở cho thấy 1 kế hoạch đang áp dụng và 4 trường hợp thiếu kế hoạch hiện hành. Cả 5 có MANAGE. Thử lại qua chi tiết học viên và qua chương trình, bao gồm thu hồi quyền khi đang mở.
- ChatGiHiHi là nơi yêu cầu AI tạo hay điều chỉnh lịch. Đã bỏ lối vào từ StudentWorkoutPlansScreen, TrainerProgramScreen, WorkoutPlanDetailScreen, TrainerWorkoutPlanDetailScreen, StudentWorkoutScheduleDetailScreen và TrainerWorkoutScheduleScreen. Giữ khả năng đọc đề xuất cũ qua liên kết, phân tích tiến độ, kiến thức và dinh dưỡng vì các mục này phục vụ tác vụ riêng.
- Tách yêu cầu xem trước khỏi quyết định lưu. Trên Windows cần tzdata để ZoneInfo kiểm tra múi giờ. Khi thiếu, AI service có thể trả 200 cho health nhưng 422 cho lượt chat. Với tzdata, câu hỏi kiến thức của fixture nhận NO_RELEVANT_EVIDENCE. Provider mô phỏng chưa chứng minh chất lượng AI thật.
- Kiểm tra Cá nhân hóa với hồ sơ kép, hồ sơ thiếu và quan hệ tạm dừng. Chuyển người khi đang có bản nháp, mở kho, kiểm tra lịch cá nhân và quyền ghi riêng biệt. Kiểm tra hủy bộ lọc, tìm không dấu và quay về ở thư viện, trình chọn và trình tạo kế hoạch.
- Máy QA đang dùng schema 94. Khi đổi nhánh từ bản có hai tên V92, chạy Maven clean package để xóa tài nguyên biên dịch cũ. Không sửa lịch sử Flyway trên bản sao đang sử dụng.

## Trạng thái kiểm tra

Hai lượt test mobile trọng tâm đã qua lần lượt 213 và 137 test, có phần giao nhau. Đã qua 14 test Java định tuyến và 6 test Python về thời gian. Flyway đã nâng một database riêng từ V93 lên V94, giữ tên tùy chỉnh và trạng thái ngừng dùng, đủ sáu mã mục tiêu. Nhóm demo trên bản sao QA vẫn có 5 học viên, 71 buổi và 426 hiệp. ## Browser trên e0d62d51

- Web 18113, API 18122, marker gymstar-unified-20261212-v5.3. 24 sự kiện chat có marker, không có console error trong phiên QA đã quan sát. Lần tải đầu khi Metro chưa đóng gói xong bị timeout và màn trắng. Sau khi tải lại, đăng nhập thành công.
- Kiểm kích thước 360×780, 390×844, 430×932, 360×540, 360×400, 1366×768 cho trạng thái thiếu kế hoạch, form tạo, chương trình, đề xuất hợp lệ, chi tiết, lịch lặp, Cá nhân hóa, kho, thư viện, bộ lọc, biểu đồ, chat và chia sẻ. Không tràn ngang ở cấp tài liệu, không có button lồng button tại các lần đo. Chỉ một số màn được đối chiếu thêm bằng ảnh.
- Cả bốn học viên thiếu kế hoạch đều thấy nút tạo. Thử cả hai đường vào trên một hồ sơ. Học viên có kế hoạch hiển thị 2 buổi. Không ghi dữ liệu demo.
- Tìm không dấu và chuyển học viên thành công. Thư viện báo 40 bài, chọn Ngực còn 7. Hủy Lưng và quay lại từ chi tiết đều giữ 7. Kiểu chuyển động hiển thị Đẩy.
- Trên fixture riêng, bảng chia sẻ vẫn mở và còn nháp sau 12,2 giây, đổi giáo án về đúng danh sách. Đã xóa nháp kiểm thử chưa gửi. Câu thứ hai chuyển sang hỏi dụng cụ. Câu hủy dài bị hỏi lại, có bổ sung test hồi quy và sửa sau phiên này.
- Cần kiểm tiếp các luồng ghi hai chiều, tập đủ buổi, quyền theo ngày, thiết bị Expo Go, AI thật và Admin duyệt.

## Danh mục mã nguồn

Đường dẫn tương đối trong apps/mobile/src. Các số đếm là số lần khớp cú pháp TSX hoặc từ khóa, có thể gồm khai báo và nhánh không hoạt động. Dùng để định vị nơi cần kiểm tra trực tiếp. Không suy ra số nút hiển thị hay trạng thái nghiệm thu từ bảng này.

| Tệp | Dấu hiệu trong mã nguồn |
| --- | --- |
| `app/(app)/(tabs)/_layout.tsx` | Route |
| `app/(app)/(tabs)/chatbot.tsx` | Route, Màn ×3 |
| `app/(app)/(tabs)/index.tsx` | Route |
| `app/(app)/(tabs)/messages.tsx` | Route, Màn ×3 |
| `app/(app)/(tabs)/personalize.tsx` | Route, Màn ×3 |
| `app/(app)/(tabs)/profile.tsx` | Route, Màn ×3 |
| `app/(app)/_layout.tsx` | Route, Liên kết sâu ×2 |
| `app/(app)/ai-knowledge/conversation.tsx` | Route, Màn ×3, Điều hướng ×3, Liên kết sâu ×2 |
| `app/(app)/ai-knowledge/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/appointments/[appointmentId]/index.tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/appointments/[appointmentId]/reschedule.tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/appointments/index.tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/appointments/new.tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/appointments/requests/[requestId].tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/attention/index.tsx` | Route, Màn ×3 |
| `app/(app)/chat/[conversationId].tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/chat/index.tsx` | Route |
| `app/(app)/chat/linked/[messageId].tsx` | Route, Màn ×2, Liên kết sâu ×2 |
| `app/(app)/chat/new.tsx` | Route, Liên kết sâu ×2 |
| `app/(app)/coach-application.tsx` | Route |
| `app/(app)/coach.tsx` | Route, Màn ×3 |
| `app/(app)/coaching/[relationshipId]/ai-knowledge.tsx` | Route, Màn ×3, Lỗi, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/attention.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/change-proposals/[proposalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/change-proposals/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/change-proposals/new.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/goal.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/measurements.tsx` | Route, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/nutrition-strategy.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/nutrition.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/planned-workout-series/[seriesId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/planned-workout-series/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/planned-workout-series/new.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/program.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/progress-summary.tsx` | Route, Màn ×3, Lỗi, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/progress.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/schedule-proposals/[proposalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/schedule-proposals/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/schedule-proposals/new.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/sharing.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/workout-history/[executionId].tsx` | Route, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/workout-history/index.tsx` | Route, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/workout-plans/new.tsx` | Route, Màn ×3, Lỗi ×2, Liên kết sâu ×2 |
| `app/(app)/coaching/[relationshipId]/workout-schedule.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/coaching/index.tsx` | Route, Màn ×3 |
| `app/(app)/coaching/invite.tsx` | Route |
| `app/(app)/coaching/my-qr.tsx` | Route, Màn ×3 |
| `app/(app)/coaching/qr-profile.tsx` | Route, Màn ×3 |
| `app/(app)/coaching/qr.tsx` | Route, Màn ×3 |
| `app/(app)/coaching/trainers.tsx` | Route |
| `app/(app)/diary.tsx` | Route, Màn ×3 |
| `app/(app)/exercises/[exerciseId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/exercises/index.tsx` | Route, Màn ×6, Điều hướng ×3 |
| `app/(app)/goal-proposals/[proposalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/goals/[goalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/goals/index.tsx` | Route, Màn ×3 |
| `app/(app)/inbody.tsx` | Route, Màn ×3 |
| `app/(app)/measurements/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/notifications/index.tsx` | Route, Màn ×2 |
| `app/(app)/notifications/push.tsx` | Route, Màn |
| `app/(app)/nutrition/food-analysis.tsx` | Route, Màn ×3 |
| `app/(app)/nutrition/index.tsx` | Route, Màn ×3 |
| `app/(app)/nutrition/strategy.tsx` | Route, Màn ×3 |
| `app/(app)/planned-workout-series/[seriesId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/planned-workout-series/index.tsx` | Route, Màn ×3 |
| `app/(app)/planner-library.tsx` | Route, Màn ×3 |
| `app/(app)/profile/details.tsx` | Route, Màn ×3 |
| `app/(app)/progress/index.tsx` | Route, Màn ×3 |
| `app/(app)/progress-summary/[runId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/progress-summary/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/social-chat/[id].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/students/[studentId]/workout-plans/[planId]/builder.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/students/[studentId]/workout-plans/[planId]/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/trainer-profile.tsx` | Route, Màn ×3 |
| `app/(app)/workout-change-proposals/[proposalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-change-proposals/index.tsx` | Route, Màn ×3 |
| `app/(app)/workout-plans/[planId]/edit.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-plans/[planId]/history.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-plans/[planId]/index.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-plans/[planId]/schedule.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-plans/[planId]/series.tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-plans/index.tsx` | Route, Màn ×3 |
| `app/(app)/workout-plans/new.tsx` | Route, Màn ×3 |
| `app/(app)/workout-schedule-proposals/[proposalId].tsx` | Route, Màn ×3, Liên kết sâu ×2 |
| `app/(app)/workout-schedule-proposals/index.tsx` | Route, Màn ×3 |
| `app/(app)/workouts/[executionId].tsx` | Route, Màn ×3, Lỗi, Liên kết sâu ×2 |
| `app/(app)/workouts/current.tsx` | Route, Màn ×3 |
| `app/(app)/workouts/history.tsx` | Route, Màn ×3 |
| `app/(app)/workouts/schedule/[occurrenceId].tsx` | Route, Màn ×3, Liên kết sâu ×3 |
| `app/(app)/workouts/schedule.tsx` | Route, Màn ×3 |
| `app/(auth)/_layout.tsx` | Route |
| `app/(auth)/register.tsx` | Route, Màn ×3 |
| `app/(auth)/sign-in.tsx` | Route, Màn ×3 |
| `app/(auth)/verify-email.tsx` | Route, Màn ×3 |
| `app/(onboarding)/_layout.tsx` | Route |
| `app/(onboarding)/select.tsx` | Route, Màn ×3 |
| `app/(onboarding)/student.tsx` | Route, Màn ×3 |
| `app/(onboarding)/trainer.tsx` | Route, Màn ×3 |
| `app/_layout.tsx` | Route, Màn ×7, Lỗi ×6, Liên kết sâu ×2 |
| `app/index.tsx` | Route |
| `components/animated-icon.tsx` | Màn ×2 |
| `components/CapabilitySwitcher.tsx` | Nút ×2 |
| `components/external-link.tsx` | Link |
| `components/ui/collapsible.tsx` | Nút |
| `components/ui/DateInputField.tsx` | Modal, Nút ×2, Lỗi ×8 |
| `components/ui/DatePickerModal.tsx` | Modal, Nút ×11, Trống |
| `components/ui/MealTypeSelector.tsx` | Nút |
| `components/ui/TimezoneContextPicker.tsx` | Nút ×2 |
| `design-system/components/AppButton.tsx` | Nút |
| `design-system/components/AppCard.tsx` | Nút, Trống, Lỗi ×5 |
| `design-system/components/AppIcon.tsx` | Menu ×5, Lỗi ×3 |
| `design-system/components/NavigationAction.tsx` | Nút |
| `design-system/components/StudentBottomNav.tsx` | Nút, Điều hướng |
| `features/ai-knowledge/AiAgentConversationScreen.tsx` | Màn, Sheet ×2, Nút ×18, Trống, Lỗi ×45 |
| `features/ai-knowledge/AiKnowledgeScreen.tsx` | Màn, Nút ×12, Trống ×2, Lỗi ×31, Điều hướng ×6 |
| `features/ai-workout-reschedule/AiWorkoutRescheduleModal.tsx` | Modal, Nút ×6, Lỗi ×37, Liên kết sâu ×3, AI lịch ×7 |
| `features/appointments/AppointmentScreens.tsx` | Màn ×4, Nút ×20, Trống, Lỗi ×84, Điều hướng ×8 |
| `features/appointments/TrainerCalendar.tsx` | Sheet, Nút ×9, Trống, Lỗi ×2, Điều hướng ×5 |
| `features/attention/AttentionReviewScreen.tsx` | Màn, Nút ×13, Trống ×7, Lỗi ×65 |
| `features/auth/AuthContext.tsx` | Lỗi ×26 |
| `features/auth/HomeScreen.tsx` | Màn, Nút ×4, Trống ×2, Điều hướng ×11 |
| `features/auth/RegisterScreen.tsx` | Màn, Nút ×2, Lỗi ×57, Điều hướng ×2 |
| `features/auth/SessionGateScreen.tsx` | Màn, Nút, Lỗi ×3 |
| `features/auth/SignInScreen.tsx` | Màn, Nút ×3, Trống ×2, Lỗi ×49, Điều hướng ×2 |
| `features/auth/VerifyEmailScreen.tsx` | Màn, Nút ×3, Lỗi ×18, Điều hướng ×2, Liên kết sâu ×2 |
| `features/chat/ChatCapture.tsx` | Màn, Modal, Nút ×12, Lỗi ×44, Liên kết sâu |
| `features/chat/ChatContentCard.tsx` | Sheet, Nút ×4, Lỗi ×21 |
| `features/chat/ChatContentComposer.tsx` | Modal, Sheet ×2, Nút ×3, Lỗi ×52 |
| `features/chat/ChatScreens.tsx` | Màn ×6, Sheet ×2, Nút ×34, Menu ×4, Trống ×7, Lỗi ×161, Điều hướng ×38 |
| `features/chat/ChatSharePicker.tsx` | Modal, Nút ×8, Trống, Lỗi ×16 |
| `features/chat/ChatTextEntry.tsx` | Nút ×2 |
| `features/chat/ChatVoicePlayer.tsx` | Lỗi ×12 |
| `features/chat/ConversationDetails.tsx` | Sheet ×2, Nút ×5, Trống, Lỗi ×3 |
| `features/chat/ConversationUi.tsx` | Màn, Nút ×3, Trống, Lỗi |
| `features/chat/InlinePhotoPicker.tsx` | Nút ×7, Trống ×2, Lỗi ×28, Liên kết sâu |
| `features/chat/InlineVoiceRecorder.tsx` | Nút ×6, Menu, Lỗi ×7 |
| `features/chat/MessageBubble.tsx` | Nút ×3 |
| `features/chat/MessengerScreen.tsx` | Màn ×3, Sheet, Nút ×36, Menu ×5, Trống ×8, Lỗi ×49, Điều hướng ×14 |
| `features/chat/MessengerUi.tsx` | Trống |
| `features/chat/OlderMessagesStatus.tsx` | Nút, Lỗi ×6 |
| `features/chat/PushReceiptListener.tsx` | Điều hướng |
| `features/chat/PushSettingsScreen.tsx` | Màn, Nút ×6, Lỗi ×46, Điều hướng ×3 |
| `features/chat/SharedMeasurements.tsx` | Nút, Trống |
| `features/chat/SharedSnapshotView.tsx` | Nút, Trống ×4 |
| `features/chat/SharedTemplateCalendar.tsx` | Trống ×3 |
| `features/chat/ShareSheetBody.tsx` | Lỗi ×6 |
| `features/chat/TemplateSharePicker.tsx` | Nút ×5, Trống, Lỗi ×25, Điều hướng |
| `features/chatbot/ChatbotSession.tsx` | Lỗi |
| `features/chatbot/ChatbotTurnImage.tsx` | Nút ×2, Lỗi ×10 |
| `features/chatbot/EquipmentChoices.tsx` | Nút ×3, Lỗi ×6 |
| `features/chatbot/InbodyDraftReviewSheet.tsx` | Modal, Nút ×14, Lỗi ×52 |
| `features/chatbot/InlineWorkflowCard.tsx` | Nút ×16, Menu ×8, Lỗi ×21, AI lịch ×14 |
| `features/chatbot/LimitationsChoices.tsx` | Nút ×3, Lỗi ×10 |
| `features/chatbot/MealPlanDayTimeline.tsx` | Nút, Trống |
| `features/chatbot/NutritionMealPlanEditorCard.tsx` | Nút ×11, Trống ×3, Lỗi ×18 |
| `features/chatbot/PlanRangeEditorCard.tsx` | Nút ×6, Lỗi ×7 |
| `features/chatbot/WorkflowDraftPreviewSheet.tsx` | Modal ×2, Nút ×27, Lỗi ×51, AI lịch ×11 |
| `features/coaching/CoachHeading.tsx` | Nút, Điều hướng ×3 |
| `features/coaching/CoachingHubScreen.tsx` | Màn, Nút ×9, Trống ×7, Lỗi ×8, Điều hướng ×11 |
| `features/coaching/CoachingQrScannerScreen.tsx` | Màn, Nút ×15, Trống ×6, Lỗi ×21, Điều hướng ×8, Liên kết sâu ×3 |
| `features/coaching/components/ActionRow.tsx` | Nút |
| `features/coaching/components/CoachingUi.tsx` | Nút ×2 |
| `features/coaching/MyCoachingQrScreen.tsx` | Màn, Nút ×8, Trống, Lỗi ×23, Điều hướng ×3, Liên kết sâu |
| `features/coaching/QrProfilePreviewScreen.tsx` | Màn, Nút ×3, Lỗi ×24, Điều hướng ×4, Liên kết sâu ×2 |
| `features/coaching/RelationshipDetailScreen.tsx` | Màn, Modal, Nút ×8, Trống, Lỗi ×28, Điều hướng ×23 |
| `features/coaching/SharingPermissionsScreen.tsx` | Màn, Modal, Sheet, Nút ×7, Lỗi ×28 |
| `features/coaching/StudentLookupScreen.tsx` | Màn, Nút ×2, Lỗi ×11, Điều hướng |
| `features/coaching/TrainerDirectoryScreen.tsx` | Màn, Nút ×2, Trống ×2, Lỗi ×10, Điều hướng |
| `features/coaching/TrainerStudentGoalScreen.tsx` | Màn, Modal, Nút ×3, Trống ×5, Lỗi ×19, Điều hướng ×3 |
| `features/coaching/TrainerStudentProgressScreen.tsx` | Màn ×4, Lỗi ×4 |
| `features/coaching/TrainerWorkoutHistory.tsx` | Màn ×9, Nút, Trống ×2, Lỗi ×3, Điều hướng ×3 |
| `features/daily-diary/coach/CoachChatModal.tsx` | Màn ×2, Modal, Nút, Lỗi ×5 |
| `features/daily-diary/coach/CoachProfileModal.tsx` | Modal ×2, Nút ×6, Trống ×2, Lỗi ×20, Điều hướng |
| `features/daily-diary/coach/CoachProposalModal.tsx` | Modal, Nút ×7, Trống ×4, Lỗi ×32, Điều hướng ×2 |
| `features/daily-diary/coach/CoachRescheduleModal.tsx` | Modal, Nút ×6, Lỗi ×18, Điều hướng |
| `features/daily-diary/coach/CoachUi.tsx` | Modal ×2, Nút ×4, Lỗi |
| `features/daily-diary/components/DatedRangeCalendar.tsx` | Nút ×2, Trống ×2 |
| `features/daily-diary/components/DayDiaryModal.tsx` | Modal, Nút ×5, Trống, Lỗi ×5 |
| `features/daily-diary/components/DayNutritionLogger.tsx` | Nút ×5, Lỗi ×7 |
| `features/daily-diary/components/DayWorkoutLogger.tsx` | Màn ×2, Modal, Nút ×22, Trống ×5, Lỗi ×22 |
| `features/daily-diary/components/EnergySummaryCard.tsx` | Nút ×2, Trống ×2, Lỗi ×8 |
| `features/daily-diary/components/GymStarSheet.tsx` | Modal, Nút ×2 |
| `features/daily-diary/components/HomeMetricCards.tsx` | Nút ×3, Trống ×3, Lỗi ×6 |
| `features/daily-diary/components/HomeScheduleTimeline.tsx` | Nút ×3, Trống ×10, Lỗi ×7 |
| `features/daily-diary/components/MonthlyDiaryCalendar.tsx` | Nút ×6, Trống, Lỗi ×6 |
| `features/daily-diary/components/PersonalPlannerCalendar.tsx` | Modal, Sheet, Nút ×2, Trống ×2, Lỗi ×3, Điều hướng |
| `features/daily-diary/components/PlannerDayEditor.tsx` | Modal, Sheet ×2, Nút ×34, Menu ×10, Trống ×11, Lỗi ×59 |
| `features/daily-diary/components/PlannerDaySummary.tsx` | Trống ×2 |
| `features/daily-diary/components/PlannerLibrary.tsx` | Modal ×2, Sheet ×5, Nút ×21, Trống ×12, Lỗi ×60 |
| `features/daily-diary/components/PlannerProposals.tsx` | Nút ×3, Trống ×4, Lỗi ×3, Điều hướng |
| `features/daily-diary/components/PlannerTimePicker.tsx` | Nút ×4, Lỗi ×8 |
| `features/daily-diary/components/ReadOnlyScheduleCalendar.tsx` | Nút ×4, Trống ×2, Lỗi ×4 |
| `features/daily-diary/components/SavePlannerTemplateButton.tsx` | Sheet, Nút ×2, Lỗi ×17 |
| `features/daily-diary/components/TemplateDayDeleteConfirmation.tsx` | Nút ×3 |
| `features/daily-diary/components/WeightSummaryCard.tsx` | Nút ×2, Trống ×9, Lỗi ×10 |
| `features/daily-diary/LegacyDailyDiaryScreen.tsx` | Màn, Modal ×2, Nút, Lỗi ×8, Điều hướng ×8 |
| `features/daily-diary/PersonalizationTabScreen.tsx` | Màn, Sheet ×2, Nút ×8, Trống ×4, Lỗi ×52, Điều hướng ×4, Liên kết sâu ×2 |
| `features/daily-diary/PlannerLibraryScreen.tsx` | Màn, Nút, Điều hướng ×5 |
| `features/daily-diary/StudentChatbotTabScreen.tsx` | Màn, Modal ×3, Sheet ×2, Nút ×22, Link ×2, Menu ×51, Trống ×4, Lỗi ×97, Liên kết sâu ×2 |
| `features/daily-diary/StudentCoachTabScreen.tsx` | Màn ×4, Modal ×3, Nút ×20, Trống ×4, Lỗi ×14, Điều hướng ×10 |
| `features/daily-diary/StudentDailyDiaryHome.tsx` | Sheet, Nút ×8, Trống ×2, Lỗi ×13, Điều hướng ×4 |
| `features/daily-diary/StudentProfileFooterHub.tsx` | Modal, Nút ×5, Điều hướng ×13 |
| `features/daily-diary/StudentTabPager.tsx` | Điều hướng |
| `features/exercise/components/ExerciseCatalogContent.tsx` | Modal, Nút ×7, Trống ×3, Lỗi ×27 |
| `features/exercise/components/ExerciseFilterModal.tsx` | Modal, Nút ×6, Lỗi ×5 |
| `features/exercise/components/ExerciseListItem.tsx` | Nút, Trống ×2 |
| `features/exercise/components/SearchAndFilterBar.tsx` | Nút ×3 |
| `features/exercise/ExerciseCatalogScreen.tsx` | Màn, Điều hướng ×4 |
| `features/exercise/ExerciseDetailScreen.tsx` | Màn, Nút ×3, Trống ×2, Lỗi ×28, Điều hướng ×3 |
| `features/exercise/ExercisePicker.tsx` | Nút ×2 |
| `features/exercise/StudentLibraryScreen.tsx` | Màn, Modal, Nút ×7, Trống ×4, Lỗi ×20, Điều hướng |
| `features/goal/components/CreateGoalModal.tsx` | Modal, Nút ×3, Lỗi ×78 |
| `features/goal/components/CreateGoalProposalModal.tsx` | Modal, Nút ×3, Lỗi ×17 |
| `features/goal/components/CreateGoalTransitionModal.tsx` | Modal, Nút ×3, Lỗi ×34 |
| `features/goal/components/CreateGoalVersionModal.tsx` | Modal, Nút ×2, Lỗi ×33 |
| `features/goal/components/GoalHistoryTab.tsx` | Nút ×6, Trống ×9, Lỗi ×30 |
| `features/goal/components/GoalOverviewTab.tsx` | Trống ×2 |
| `features/goal/components/GoalProposalsTab.tsx` | Nút ×5, Trống ×7, Lỗi ×24, Điều hướng |
| `features/goal/components/GoalTargetsTab.tsx` | Trống ×8 |
| `features/goal/components/PauseResumeGoalModal.tsx` | Modal, Nút ×4, Lỗi ×15 |
| `features/goal/CurrentGoalScreen.tsx` | Màn, Modal ×4, Nút ×11, Trống ×9, Lỗi ×54, Điều hướng ×5 |
| `features/goal/GoalProposalDetailScreen.tsx` | Màn ×4, Modal, Nút ×8, Trống ×4, Lỗi ×60, Điều hướng ×5 |
| `features/measurements/BodyMap.tsx` | Sheet, Nút ×9, Trống, Lỗi ×36, Điều hướng ×3 |
| `features/measurements/components/AddMeasurementModal.tsx` | Sheet, Nút ×3, Lỗi ×14 |
| `features/measurements/components/CorrectMeasurementModal.tsx` | Sheet, Nút ×2, Lỗi ×13 |
| `features/measurements/InbodyScreen.tsx` | Màn, Sheet, Nút ×11, Trống, Lỗi ×4, Điều hướng ×4 |
| `features/measurements/MeasurementsScreen.tsx` | Màn, Modal ×2, Nút ×7, Trống ×5, Lỗi ×18, Điều hướng ×3 |
| `features/measurements/MetricRuler.tsx` | Nút ×2, Trống |
| `features/measurements/SavedInbodyExport.tsx` | Sheet, Nút ×3, Trống |
| `features/nutrition/FoodAnalysisScreen.tsx` | Màn, Nút ×20, Trống ×2, Lỗi ×98, Điều hướng, Liên kết sâu ×2 |
| `features/nutrition/MealPlanLibraryScreen.tsx` | Màn ×3 |
| `features/nutrition/NutritionScreen.tsx` | Màn, Nút ×23, Trống ×7, Lỗi ×26, Điều hướng ×5, Liên kết sâu ×2 |
| `features/nutrition/NutritionStrategyScreen.tsx` | Màn, Nút ×28, Trống ×6, Lỗi ×57 |
| `features/nutrition/TrainerNutritionScreen.tsx` | Màn ×2, Nút ×4, Trống ×2, Lỗi ×12 |
| `features/onboarding/ChoosePurposeScreen.tsx` | Màn, Nút ×3, Điều hướng ×2 |
| `features/progress/components/UploadProgressPhotoModal.tsx` | Modal, Nút ×4, Lỗi ×19 |
| `features/progress/ProgressDashboardScreen.tsx` | Màn, Modal, Nút ×8, Trống ×9, Lỗi ×14, Điều hướng ×5 |
| `features/progress-summary/ProgressSummaryScreen.tsx` | Màn, Nút ×7, Trống ×4, Lỗi ×40, Điều hướng ×3 |
| `features/shared/useDraftDiscard.tsx` | Sheet, Nút ×2 |
| `features/student/StudentLogoutAction.tsx` | Modal, Nút ×4 |
| `features/student/StudentOnboardingScreen.tsx` | Màn, Nút ×7, Lỗi ×54, Điều hướng ×3 |
| `features/student/StudentPersonalScreen.tsx` | Màn, Modal, Nút ×16, Link, Trống, Lỗi ×50, Điều hướng ×5, Liên kết sâu |
| `features/student/StudentProfileScreen.tsx` | Màn, Sheet, Nút ×10, Trống ×4, Lỗi ×80, Điều hướng ×4 |
| `features/trainer/CoachApplicationPreview.tsx` | Modal ×3, Sheet ×2, Nút ×13, Lỗi ×162, Điều hướng ×4 |
| `features/trainer/CoachIdentityFlowModal.tsx` | Màn ×9, Modal, Nút ×16, Trống, Lỗi ×83, Liên kết sâu ×2 |
| `features/trainer/CoachIdentityVerificationSection.tsx` | Nút ×2, Lỗi ×23 |
| `features/trainer/TrainerHomeScreen.tsx` | Màn, Nút ×6, Điều hướng ×6 |
| `features/trainer/TrainerOnboardingScreen.tsx` | Màn, Nút ×3, Lỗi ×61, Điều hướng ×2 |
| `features/trainer/TrainerProfileScreen.tsx` | Màn, Sheet ×2, Nút ×16, Trống ×2, Lỗi ×117, Điều hướng ×3 |
| `features/workout-execution/components/WorkoutExecutionUi.tsx` | Nút ×3 |
| `features/workout-execution/WorkoutExecutionScreen.tsx` | Màn ×5, Modal ×2, Nút ×17, Trống ×8, Lỗi ×56, Điều hướng ×7 |
| `features/workout-execution/WorkoutHistoryScreen.tsx` | Màn, Nút ×4, Trống ×5, Lỗi ×10, Điều hướng ×5 |
| `features/workout-plan/components/AiWorkoutAdjustmentModal.tsx` | Modal ×2, Nút ×30, Trống ×15, Lỗi ×115, Liên kết sâu ×12, AI lịch ×16 |
| `features/workout-plan/components/AiWorkoutProposalModal.tsx` | Modal, Nút ×14, Trống ×6, Lỗi ×70, AI lịch ×9 |
| `features/workout-plan/components/WorkoutPlanContextNotice.tsx` | Nút ×5, Trống, Lỗi ×7, Điều hướng |
| `features/workout-plan/components/WorkoutPlanVersionContent.tsx` | Trống, Lỗi ×10 |
| `features/workout-plan/components/WorkoutUi.tsx` | Nút ×2 |
| `features/workout-plan/StudentWorkoutPlansScreen.tsx` | Màn, Nút ×9, Trống ×3, Lỗi ×20, Điều hướng ×8 |
| `features/workout-plan/TrainerProgramScreen.tsx` | Màn, Sheet, Nút ×3, Trống ×4, Lỗi ×15, Điều hướng ×7 |
| `features/workout-plan/TrainerWorkoutPlanDetailScreen.tsx` | Màn, Modal, Nút ×10, Trống ×3, Lỗi ×40, Điều hướng ×4 |
| `features/workout-plan/WorkoutPlanBuilderScreen.tsx` | Màn, Modal ×2, Sheet, Nút ×14, Trống, Lỗi ×51, Điều hướng ×6 |
| `features/workout-plan/WorkoutPlanDetailScreen.tsx` | Màn ×6, Modal ×2, Nút ×12, Trống, Lỗi ×25, Điều hướng ×6 |
| `features/workout-plan/WorkoutPlanHistoryScreen.tsx` | Màn, Modal, Nút ×6, Trống ×2, Lỗi ×18, Điều hướng ×4 |
| `features/workout-recurrence/RecurrenceCreateScreen.tsx` | Màn ×2, Nút ×4, Lỗi ×41, Điều hướng |
| `features/workout-recurrence/RecurrenceDetailScreen.tsx` | Màn ×3, Nút ×10, Trống, Lỗi ×18, Điều hướng ×3 |
| `features/workout-recurrence/RecurrenceListScreen.tsx` | Màn ×2, Nút ×4, Trống ×2, Lỗi ×17, Điều hướng ×3 |
| `features/workout-schedule/components/AiWorkoutRescheduleModal.tsx` | Modal, Nút ×10, Trống, Lỗi ×32, Liên kết sâu ×6, AI lịch ×14 |
| `features/workout-schedule/StudentConfirmBatchScreen.tsx` | Màn, Nút ×7, Trống ×3, Lỗi ×53, Điều hướng ×4 |
| `features/workout-schedule/StudentWorkoutScheduleDetailScreen.tsx` | Màn, Modal, Nút ×12, Trống ×6, Lỗi ×33, Điều hướng ×7, Liên kết sâu ×5, AI lịch ×3 |
| `features/workout-schedule/StudentWorkoutScheduleScreen.tsx` | Màn, Nút ×9, Trống ×3, Lỗi ×39, Điều hướng ×7 |
| `features/workout-schedule/TrainerWorkoutScheduleScreen.tsx` | Màn, Nút ×5, Trống ×8, Lỗi ×17, Điều hướng ×5 |
| `features/workout-schedule-change-proposals/StudentChangeProposalDetailScreen.tsx` | Màn, Nút ×9, Trống ×2, Lỗi ×30, Điều hướng ×7 |
| `features/workout-schedule-change-proposals/StudentChangeProposalsScreen.tsx` | Màn, Nút ×4, Trống ×3, Lỗi ×13, Điều hướng ×4 |
| `features/workout-schedule-change-proposals/TrainerChangeProposalDetailScreen.tsx` | Màn, Nút ×5, Trống, Lỗi ×27, Điều hướng ×4 |
| `features/workout-schedule-change-proposals/TrainerChangeProposalsScreen.tsx` | Màn, Nút ×4, Trống ×2, Lỗi ×15, Điều hướng ×2 |
| `features/workout-schedule-change-proposals/TrainerCreateChangeProposalScreen.tsx` | Màn, Nút ×6, Trống ×4, Lỗi ×32, Điều hướng ×4 |
| `features/workout-schedule-proposals/StudentScheduleProposalDetailScreen.tsx` | Màn, Nút ×7, Trống ×2, Lỗi ×26, Điều hướng ×5 |
| `features/workout-schedule-proposals/StudentScheduleProposalsScreen.tsx` | Màn, Nút ×3, Trống ×3, Lỗi ×7, Điều hướng ×4 |
| `features/workout-schedule-proposals/TrainerCreateScheduleProposalScreen.tsx` | Màn, Sheet, Nút ×11, Trống ×8, Lỗi ×63, Điều hướng ×3 |
| `features/workout-schedule-proposals/TrainerScheduleProposalDetailScreen.tsx` | Màn, Nút ×4, Trống, Lỗi ×26, Điều hướng ×3 |
| `features/workout-schedule-proposals/TrainerScheduleProposalsScreen.tsx` | Màn, Nút ×4, Trống ×2, Lỗi ×15, Điều hướng ×2 |
