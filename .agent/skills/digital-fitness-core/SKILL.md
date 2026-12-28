---
name: digital-fitness-core
description: Preserve the product boundaries, terminology, authority rules, and evolutionary architecture of the AI-integrated personalized online fitness coaching system. Use for every feature, design, coding, review, or documentation task in this project; combine it with the relevant domain skill.
---

# Digital Fitness Core

Use the official Vietnamese project name: **HỆ THỐNG HUẤN LUYỆN THỂ HÌNH TRỰC TUYẾN ĐƯỢC CÁ NHÂN HÓA TÍCH HỢP TRÍ TUỆ NHÂN TẠO**. The product is a Digital Fitness Coaching Platform for Students, Personal Trainers, and platform Administrators.

## Product model

- Support exactly two coaching modes: `SELF_DIRECTED` and `HUMAN_COACH`.
- Treat AI as `AI Assistance`, never as a third coaching mode or business authority.
- Store coaching responsibility in time-bounded `Coaching Period` history, not as a permanent Student Profile field.
- Use one common User identity with independent Student and Trainer profiles/capabilities. One user may have both roles.
- Keep Fitness Goal, Coaching Relationship, Coaching Period, Workout Plan, Appointment, Actual Workout, Nutrition Goal, and Measurement as distinct lifecycles.

## Invariants that no implementation may break

1. Fitness history is continuous. New goals, new trainers, coaching-mode changes, pause/resume, and new plan versions never erase earlier workouts, measurements, nutrition, progress, RPE, or plan history.
2. Student owns personal Fitness Goals and Nutrition Goals. Trainer may propose changes; Student accepts or rejects. Admin never decides them. AI only recommends.
3. In `HUMAN_COACH`, Trainer controls Workout Plan decisions within an active authorized relationship. In `SELF_DIRECTED`, Student decides. AI output must be proposed, validated, and approved before application.
4. PostgreSQL is the system of record. Redis is temporary infrastructure. Object storage holds media. AI is not a source of truth.
5. Missing data is `NULL`/`NOT_AVAILABLE`, never zero. Do not infer body composition, calorie intake, or progress from absent, stale, suspect, or incomplete data.
6. Planned Workout and Actual Workout are separate. Planned date and performed date are separate. Completion and schedule adherence are separate.
7. Coaching Appointment is not a Workout Session. A cancelled/rescheduled appointment may leave a self-performable workout executable.
8. Admin is platform authority, not coaching authority. Apply least privilege, scoped privileged access, step-up authentication, and immutable audit for sensitive operations.
9. Prefer deterministic rules and Progress Engine signals before LLM reasoning. Explain evidence, recency, quality, and uncertainty.
10. Start as a Spring Boot modular monolith. Keep FastAPI AI Service isolated behind Spring orchestration. Split services only for demonstrated workload or organizational need.

## Technology baseline

- Mobile: React Native, TypeScript, Expo, Expo Router, TanStack Query, Axios, Zustand, React Hook Form.
- Admin web: React and TypeScript.
- Core backend: Java, Spring Boot, Spring Security, Spring Data JPA, JWT, WebSocket, Bean Validation, OpenAPI, Flyway.
- AI: Python and FastAPI with Context Builder, Rule Engine, RAG, structured output, validation, audit, and recommendation lifecycle.
- Data: PostgreSQL plus pgvector, Redis, and S3-compatible object storage.

## Routing

Load the focused skill for the requested area: identity/access; goals/coaching; workout execution; scheduling/collaboration; measurement/progress; nutrition; AI assistance; exercise/knowledge content; trainer workspace; admin governance; backend/data; mobile; admin web; security/operations; testing; commercial expansion; or advanced sensing.

For UI/screens/navigation/tokens or visual QA, load [digital-fitness-ui](../digital-fitness-ui/SKILL.md) and its [canonical GymStar source](../../../docs/06-ui-ux/references/gymstar-prototype-reference.md). Visual coverage does not grant business authority or replace these invariants.

When requirements conflict, preserve the invariants above and call out the conflict. Distinguish target-product design from roadmap order: a later implementation phase does not remove the domain boundary from the target architecture.

## Phase 2 routing

For a Phase 2 task, follow root `AGENTS.md` section “Phase 2 execution” and read the approved release scope, data/authority matrix and implementation plan before the focused skill. Version 1.0/D01–D07 are approved by the project owner on 2026-10-04; implementation evidence and release gates remain separate. Use current executable contracts/Flyway to plan the gap, without asking again for settled design decisions.

## GymStar · 2026-12-12

One actor can own both profiles. Preserve personal history. Resolve coaching authority per relationship, period and scope. Verification, canCoach, and accepting new students are distinct.

## GymStar v5.11 · Phạm vi huấn luyện

Quyết định của owner thay thế hướng dẫn cũ về điều hướng. Chi tiết học viên chỉ gồm Nhắn tin, Lịch tập, Đề xuất lịch tập, Tiến độ và số đo cùng thao tác vòng đời quan hệ. Giữ xác nhận khi tạm dừng hoặc kết thúc. Hai vai trò giữ lịch và Kho giáo án cá nhân. Từ 19/12/2026 đã gỡ hai màn nhật ký và API ghi tay. Đã gỡ ước tính bữa ăn và quản lý mục tiêu dinh dưỡng. Chatbot hỏi mục tiêu cho từng thực đơn. Giữ dữ liệu lịch sử, biểu đồ năng lượng và thực hiện buổi tập.

HLV xây dựng bài tập trong Cá nhân hóa và Kho giáo án. Dùng Đề xuất lịch tập để tạo, chỉnh sửa và gửi lịch. Không mở lại Chương trình tập luyện riêng, lịch hẹn, đề xuất lặp mới, trang thay đổi riêng, lịch sử quan hệ, đánh giá, kiến thức AI, tóm tắt AI hay chức năng quản lý nhật ký và mục tiêu của học viên. Giữ chatbot, dữ liệu lịch sử, quyền truy cập và yêu cầu giám sát. Kiểm tra liên kết cũ, thông báo, lịch qua ngày, trang thấp và trạng thái chờ khi rà giao diện.

## GymStar v5.12

Phân biệt trạng thái đề xuất và hiệu lực của buổi. Khi sửa, kiểm tra lại quyền, phiên bản đã khóa và lịch theo tuần. Giữ lịch sử và quan hệ giám sát. Không suy ra liên kết thay thế từ tên hay thời điểm.

## GymStar v5.13

- Đặt icon quay lại trong header. Tránh nút Quay lại toàn chiều rộng ở đầu trang.
- Cho phép nhấn cả card. Tách thao tác nhanh thành nút ngang hàng, bỏ nút Xem chi tiết lặp lại.
- Ẩn heading rỗng. Hiển thị múi giờ khi cần phân biệt, tránh lặp metadata, tên giáo án và tên buổi.
- Dùng sheet ngắn cho phản hồi với một động từ như Chấp nhận. Tránh ghép hai lần xác nhận.
- Tạo mới, chỉnh sửa và đổi giờ dùng chung ScheduleTime. Kiểm tra qua ngày và giờ địa phương mơ hồ.
- Phân biệt bản đã cập nhật với bản rút cuối cùng và trạng thái đề xuất với hiệu lực từng buổi.
- Không phục hồi tính năng đã gỡ dựa vào tài liệu cũ hoặc API còn phục vụ dữ liệu lịch sử.


## GymStar v5.17

Học viên có hồ sơ hợp lệ được tự quản lý lịch và giáo án cá nhân trong cả SELF_DIRECTED và HUMAN_COACH. Không cần HLV duyệt. HLV chỉ xem lịch tập theo quyền hiện hành, thay đổi qua đề xuất. Giữ buổi đã xác nhận và lịch sử, kiểm tra trùng giờ khi áp dụng và khi nhận đề xuất. Không đổi quyền AI hoặc mục tiêu chiến lược.
