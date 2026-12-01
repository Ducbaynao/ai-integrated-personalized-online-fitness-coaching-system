> **30/11/2026 — QA 7A CHƯA DUYỆT. UI19-006 đã sửa và kiểm tự động; chờ người dùng kiểm navigation thực tế. Không sang 7B/Git write. Kết quả cũ dưới đây là lịch sử; xem bổ sung UI19-006 cuối tài liệu.**

# Đợt 7A — UI v1.9 Corrections & 5-Tab Swipe Navigation

- **Branch / Worktree:** `codex/ui-v19-wave7a` (`C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\devb-ui-v19-wave7a`)
- **Checklist:** `qa-reports/prototype-v19-ui-corrections-20261129.md` (`UI19-001`..`UI19-005`)
- **Status:** Preview-ready for manual iPhone Expo Go / Web QA (chưa merge/push)

## Architectural Summary

1. **UI19-001 — Student Personal Cleanup (`StudentPersonalScreen.tsx`, `StudentLogoutAction.tsx`):**
   - Removed legacy `StudentProfileFooterHub` links from the Student Personal screen.
   - `Đăng xuất` (`logout-button` + confirmation modal with `useDiaryScope` and double-submit guard) is rendered as the final page action above safe-area bottom nav clearance.
   - Contextual entry mapping preserved without reintroducing a dashboard hub: dual-role `CapabilitySwitcher` or single-role Trainer cross-activation (`/(onboarding)/trainer`) inline above Logout; `/profile/details` placed inside `PersonalEditor`; Fitness Goal remains lifecycle-owned (`/goals`).

2. **UI19-002 — Unified Light Mode:**
   - Locked `app.json` `"userInterfaceStyle": "light"`, `_layout.tsx` `<StatusBar style="dark" />` + `Appearance.setColorScheme('light')`, and forced `@/hooks/use-color-scheme` (native + web) to return `'light'` across 81 consumers so OS Dark Mode never flips sub-screens or modals dark.
   - Converted `StudentBottomNav`, `StudentChatbotTabScreen`, `CoachingQrScannerScreen`, and `StudentCoachTabScreen` (`!connected` state) to `lightSemanticColors`; live camera feed box retains `#000000` only while `CameraView` is active.

3. **UI19-003 & UI19-004 — 5-Tab Horizontal Swipe & Index-Aware Direction:**
   - Added `(app)/(tabs)/` group (`index`, `exercises`, `chatbot`, `coach`, `profile`) using Expo Router `<Navigator router={TabRouter}>` and `StudentTabPager`.
   - Fixed tab order `0..4` without wrap-around; lazy initial mounting avoids firing inactive tab API/camera effects; visited tabs preserve local state while `useFocusEffect` blur cleanup remains intact.
   - `StudentTabShellContext` yields horizontal tab swipe to `MonthlyDiaryCalendar` drag (`moving`), QR zoom slider, and open modals, while `Gesture.Pan().activeOffsetX([-24, 24]).failOffsetY([-12, 12])` yields to vertical scroll.
   - Slide direction strictly tracks `targetIndex` vs `currentIndex` (`+width -> 0` for forward, `-width -> 0` for backward), handles far jumps in a single transition without intermediate tab flashes, treats active-tab re-tap as a no-op, and honors Reduced Motion.

4. **UI19-005 — Direct Polish:**
   - Moved Chatbot's fallback `StudentBottomNav` outside `KeyboardAvoidingView` and tightened keyboard-open bottom clearance.
   - Enforced `>= 44x44` header back button minimum touch target and nav clearance on `ExerciseDetailScreen`, and aligned `StudentLibraryScreen` to `SafeAreaView edges={['top']}`.


## UI19-006 — Bottom navigation không chuyển tab, người dùng bị kẹt ở Home.

30/11/2026: QA 7A CHƯA DUYỆT. Đã tái hiện bằng ExpoRoot/Navigator/TabRouter thật: 4 FAIL trước sửa; sau sửa focused 7 suites / 33 tests PASS, typecheck PASS, lint 0 errors/6 warnings. Nguyên nhân: nhầm state.routes lazy/visit-order với state.routeNames; thêm lỗi guard tap nhanh dựa trên render cũ. Đã sửa StudentTabPager, StudentBottomNav và link nhóm tab hợp lệ SDK58. Giữ swipe/animation, quyền và detail/back.

Chi tiết: `docs/07-development/ui19-006-navigation-blocker.md` trong worktree; evidence `qa-reports/ui-v19-wave7a-20261129/ui19-006/` (FAIL/PASS logs). Browser origin gate từ chối nên chưa click QA Web; chưa touch QA native. Không dùng tests/bundle làm QA PASS. Metro riêng được khôi phục sau OOM với RAM1536MB/1 worker; backend/proxy/DB và dữ liệu QA giữ nguyên. Preview Web http://localhost:18781 / http://192.168.1.7:18781; Expo Go exp://192.168.1.7:18781. Không stage/commit/push/PR/merge, không sang 7B; chờ người dùng xác nhận.

Preview cuối UI19-006: Web HTML 200, live iOS bundle và Web tab-layout chunk đều chứa bản sửa cuối (hash/check trong evidence/live-bundle-source-checks.json). Metro 16912; proxy 12564; backend 29148. Source verification không thay QA click/touch.
