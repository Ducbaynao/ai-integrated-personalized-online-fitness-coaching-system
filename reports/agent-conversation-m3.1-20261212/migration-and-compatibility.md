# Tương thích và runtime

Không đổi schema hay endpoint. Các trường sessionId, editReference, partialMealDays và partialRevision là metadata tùy chọn trong JSON draft. Không backfill. Không yêu cầu migration. Draft thiếu membership có thể cần hỏi lại. Không chỉnh lịch sử. Nếu quay lại Backend cũ, metadata có thể bị bỏ qua, cần kiểm tra draft đang chờ trước khi tiếp tục.

Cần cập nhật Backend và bundle Mobile sau phê duyệt. Không cần thay AI Service, model hay token cap. Không đổi runtime 8080. Không deploy. JAR services/backend/target/m31/backend-0.0.1-SNAPSHOT.jar có SHA256 fb7e3e93ba0cdc5f767aa33c813be6cbb7cf68c95c4d425d447fc4f3725019b1. Đã so byte 47 class gồm class lồng thuộc 7 file production với output compiler.

Hash giữ nguyên của M1b 8234a3dc8a4aa3b998ec258ad8bef79d57157222d949bb4682b75314407f7632, M2c 4a240000649aadea209d13028b1d84170d854896cf04392854c996052a780d68 và M3 33bf62ba359077e94d4232213865910cef4556f47ad09e7bb6e2ddae333ac7d3.
