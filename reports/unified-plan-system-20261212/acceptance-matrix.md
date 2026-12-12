# Ma trận kiểm tra

PASS chỉ áp dụng cho mức kiểm thử trong cột bằng chứng. NOT RUN gồm cả trường hợp mới kiểm một phần, chưa đủ xác nhận kịch bản. Không mục nào là nghiệm thu thiết bị.

| Mã | Kịch bản | Kết quả | Bằng chứng hoặc giới hạn |
|---|---|---|---|
| QA-01 | Yêu cầu giáo án chung → tạo cả tập và ăn. | PASS | AiPlanRangeAcceptIntegrationTest, dịch vụ thực đơn mock và PostgreSQL 18 |
| QA-02 | Yêu cầu chỉ tập → chỉ có tập. | PASS | AgentWorkflowRouterTest + workflow riêng |
| QA-03 | Yêu cầu chỉ ăn → chỉ có ăn. | PASS | AgentWorkflowRouterTest + workflow riêng |
| QA-04 | Tạo giáo án 7 ngày → đủ 7 ngày. | PASS | SimulatedMealPlanProposer + PlanRangeAcceptHandlerTest, kiểm riêng từng tầng |
| QA-05 | Giáo án 4 tuần → đủ 28 ngày. | PASS | AgentWorkflowRouterTest + test_combined_period_includes_meals_even_on_rest_days, 28 ngày với proposer offline |
| QA-06 | Thêm thực đơn vào draft tập hiện có. | PASS | AiPlanRangeAcceptIntegrationTest.supplementsOneDraftWithoutCreatingASecondPlan, PostgreSQL và generator giả lập |
| QA-07 | Thêm lịch tập vào draft ăn hiện có. | PASS | AiPlanRangeAcceptIntegrationTest.supplementsOneDraftWithoutCreatingASecondPlan, PostgreSQL và generator giả lập |
| QA-08 | Đổi món không mất bài tập. | PASS | AiPlanRangeAcceptIntegrationTest, đổi món ngày 3 và đối chiếu nguyên phần tập, mock revalidation |
| QA-09 | Đổi bài tập không mất bữa ăn. | PASS | AiPlanRangeAcceptIntegrationTest, chuyển giờ tập ngày 2 và đối chiếu nguyên phần ăn |
| QA-10 | Ngày nghỉ tập vẫn có bữa ăn. | PASS | SimulatedMealPlanProposer + PlanRangeAcceptHandlerTest, kiểm riêng từng tầng |
| QA-11 | Thiếu dị ứng → hỏi ngắn trước khi sinh thực đơn. | PASS | NutritionMealPlanServiceTest, AiWorkflowDraftIntegrationTest |
| QA-12 | Catalog thực phẩm rỗng vẫn tạo được thực đơn. | PASS | SimulatedMealPlanProposer + PlanRangeAcceptHandlerTest, kiểm riêng từng tầng |
| QA-13 | Một generator lỗi → retry phần còn thiếu. | PASS | AiPlanRangeAcceptIntegrationTest.retriesOnlyMissingMealsOnTheSameCombinedDraft, lỗi proposer giả lập rồi kiểm cùng draft, giữ phần tập |
| QA-14 | Stale revision bị từ chối. | PASS | NutritionMealPlanServiceTest, AiWorkflowDraftIntegrationTest |
| QA-15 | Lưu một draft kết hợp chỉ tạo một giáo án. | PASS | AiPlanRangeAcceptIntegrationTest, dịch vụ thực đơn mock và PostgreSQL 18 |
| QA-16 | Tất cả nguồn dùng chung danh sách. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-17 | Tất cả nguồn dùng chung chi tiết. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-18 | Tất cả nguồn dùng chung editor. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-19 | Đổi tên thực đơn AI. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-20 | Thêm bài tập vào thực đơn AI. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-21 | Thêm bữa ăn vào lịch tập AI. | PASS | AiNutritionMealPlanSaveIntegrationTest.nineLegacyPlansKeepIdentityAndHistoryOnFirstEdit, thêm bữa vào 4 giáo án dated và 2 legacy |
| QA-22 | Đổi món và khẩu phần. | PASS | unifiedPlanner + plannerMealTimes, helper và component |
| QA-23 | Xóa bài tập và bữa ăn. | PASS | planRangeWorkflowAndLibrary và monthlyPlannerLibrary |
| QA-24 | Chỉnh giờ từng sự kiện. | PASS | planRangeWorkflowAndLibrary và monthlyPlannerLibrary |
| QA-25 | Kéo thả giữa các ngày. | PASS | planRangeWorkflowAndLibrary và monthlyPlannerLibrary |
| QA-26 | Chỉnh sửa xong quay lại đúng giáo án. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-27 | Lưu xong không tạo bản trùng. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-28 | Đóng và mở lại app vẫn giữ dữ liệu. | NOT RUN | Chưa kiểm trọn kịch bản |
| QA-29 | Bỏ thay đổi khôi phục đúng snapshot. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-30 | Mất mạng khi lưu không làm mất draft. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-31 | Không mất rich nutrition data khi chỉ sửa bài tập. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-32 | Không giữ nutrient sai sau khi thay món. | PASS | unifiedPlanner + plannerMealTimes, helper và component |
| QA-33 | Apply giáo án chỉ tập lên lịch đang có cả tập và ăn. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-34 | Apply giáo án chỉ ăn lên lịch đang có cả tập và ăn. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-35 | Apply giáo án kết hợp. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-36 | Ngày trống thay thế lịch dự kiến cũ. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-37 | Giữ nguyên ngày ngoài phạm vi. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-38 | Apply xuyên tháng. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-39 | Apply xuyên năm. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-40 | Apply với ngày bắt đầu mới giữ giờ và offset. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-41 | Apply A → B chỉ còn một active selection hợp lệ. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-42 | Áp dụng lại giáo án đã chỉnh sửa. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-43 | Bấm liên tiếp không tạo trùng. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-44 | Retry cùng commandKey trả kết quả nhất quán. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-45 | Version conflict không ghi đè. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-46 | Lỗi giữa transaction phải rollback toàn bộ. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-47 | Không làm mất Actual Workout và Food Log. | PASS | AiNutritionMealPlanSaveIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest, digest dữ liệu bảo vệ |
| QA-48 | Không thay đổi Nutrition Target hoặc Fitness Goal. | PASS | AiNutritionMealPlanSaveIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest, digest dữ liệu bảo vệ |
| QA-49 | Không vượt quyền Trainer hoặc ghi vào lịch được bảo vệ. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-50 | GET lịch tháng phản ánh đúng dữ liệu sau Apply. | PASS | MonthlyPlannerIntegrationTest và MonthlyPlannerApplyEndToEndIntegrationTest |
| QA-51 | Legacy 30 ngày mở và chỉnh sửa được. | PASS | planRangeWorkflowAndLibrary và monthlyPlannerLibrary |
| QA-52 | Nutrition reference cũ thêm bài tập được. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-53 | V93 meal times được giữ nguyên. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-54 | Thực đơn cũ chưa có giờ nhận được gợi ý phù hợp. | PASS | MealTimeSuggestionsTest, thử gợi ý tách giờ đã ghi |
| QA-55 | Không nhân đôi số giáo án sau chuyển đổi. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-56 | Không thay đổi lịch hiện tại khi migrate. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-57 | Giữ đúng active selection và lịch sử. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-58 | Không chuyển nhầm dữ liệu giữa user. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-59 | Retry chuyển đổi không tạo duplicate. | PASS | AiNutritionMealPlanSaveIntegrationTest, PostgreSQL 18 |
| QA-60 | Account erasure và FK vẫn hoạt động đúng. | PASS | AiNutritionMealPlanSaveIntegrationTest, gọi đúng thứ tự hai service erasure trên DB thử nghiệm, kiểm tài khoản khác |
| QA-61 | Một thẻ đề xuất cho giáo án kết hợp. | PASS | aiAgentConversation.test.tsx, đếm thẻ, mở ngày nghỉ có bữa, kiểm ACCEPT một lần |
| QA-62 | Một nút lưu, một nút xem chi tiết. | PASS | Jest với API giả lập, chưa kiểm trên thiết bị |
| QA-63 | Một tên giáo án trong popup. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-64 | Một nút Chỉnh sửa. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-65 | Timeline tập và ăn sắp xếp chung theo giờ. | PASS | unifiedPlanner + plannerMealTimes, helper và component |
| QA-66 | Không xuất hiện editor riêng chỉ vì nguồn nutrition. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-67 | Back từ editor về chi tiết đúng giáo án. | PASS | savedMealPlanLibrary và plannerLibraryNavigation, component với API mock |
| QA-68 | Apply không tự mở popup ngày. | PASS | Jest với API giả lập, chưa kiểm trên thiết bị |
| QA-69 | Dashboard và Cá nhân hóa đọc cùng dữ liệu. | PASS | Jest với API giả lập, chưa kiểm trên thiết bị |
| QA-70 | Giao diện màn hình nhỏ và font lớn không vỡ layout. | NOT RUN | Chưa kiểm trọn kịch bản |
