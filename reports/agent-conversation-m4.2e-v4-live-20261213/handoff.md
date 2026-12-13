# M4.2E CV-13 IN_REVIEW · B · chờ phê duyệt riêng

Live NOT RUN. Không có API key, outbound provider, chi phí hoặc ledger mới. Latency không có. [Phân tích E2](adaptive.md) · [Đối chiếu schema](compatibility.md). Chưa tích hợp Backend QA hoặc điện thoại.

- Manifest V4 b6324dbeaf1186fed3d568f2659f8cc7909a6832a20d1c4d1d43176e3443761f
- Runner live.py a7979c880ba3bc678de60b24d749b5a02a0b75cca1223ca3a095fe6a56c41e2e
- Thứ tự QA02, QA10, QA01, QA04, QA18, QA17, QA21, QA20, QA26, QA28, QA31, QA32, QA40, QA39, QA38, QA45, QA47, QA52, QA53, QA55
- Năm ca đầu là pilot đã biết. 15 ca sau chưa gửi model. QA28/31/32/45 là nhóm thiếu context giao nhau. Không gọi đây là blind. Không dùng 40 ca còn lại.
- Dữ liệu gửi gồm schema, hướng dẫn, version, câu QA tổng hợp, pending và domain. Không có label, ID hay dữ liệu cá nhân. Chỉ OpenAI gpt-6-luna cv13-v4. Nhập key QA riêng qua recovery_dialog có che ký tự sau phê duyệt.
- 20 count + 20 generation, retry 0, tổng cộng dồn 52. Input 16384 output 2400. Dự phòng mỗi lượt làm tròn lên 2839 micro-USD theo giá Standard và quy ước count cũ. Mới 0,056780 USD, trước 0,017034 USD, tổng 0,073814 USD, trần 0,08 USD. Tác vụ khác quota 0.
- STRICT mặc định. CONTROLLED cần phê duyệt riêng. Dừng ngay lỗi HTTP, quyền, quota, digest, model, endpoint, usage, output không an toàn hoặc lỗi kỹ thuật. Ba lỗi schema/contract liên tiếp dừng. Lỗi ngữ nghĩa hợp lệ ghi nhận và tiếp tục. Khi phát hiện tác động ngoài phạm vi dùng --stop. Ledger services/ai-service/target/cv13-m42e-v4-b/session.db. Không chạy lại nếu đã claim. Nếu tiến trình chết, giữ reservation và khóa thủ công trước điều tra. Khi kết thúc bình thường hoặc lỗi xử lý được có stop và SHA256.

## Kiểm thử

Python -I live.py --check đạt. 24 test adapter và E2 đạt, trong đó fake HTTP đi qua cùng reserve/send, lỗi thu hồi quyền khi mở lại đã sửa bằng kiểm tra grant trước khi đọc expiry. V4 và Recovery 127 đạt, fixture autouse trong Recovery/conftest.py dùng đường tạm, kiểm manifest thay cho truy cập history. AI Service 377 đạt, 1 skip, 2 cảnh báo deprecation. Ruff đạt. OpenAPI, 14 schema, 52 fixture và 22 contract test đạt. Backend không thay đổi nên không build. Các fixture V4 qua unpack xác nhận biểu diễn được năm nhóm lỗi, chưa kiểm chứng phản hồi Luna.

## SHA256 kiểm trước và sau

- reports\agent-conversation-m4.2e-20261213\evaluation-manifest.json 5b8e31cb4686d7ec7bb90afe85c244efa46e61cf8ea3cc9d42a8d2df7d0c9a50
- services\ai-service\target\cv13-m42e-first20\session.db d805d5f85e6294ca4862e5a988ac26e8916b449a52a2946c4e5e1b0443bb15d2
- services\ai-service\target\cv13-m42e-recovery-v1\session.db 1655c7471fc2e6f2d71447a5b436ae73a19e583864889168ff831e19f65a06cd
- reports\agent-conversation-m4.2a-20261212\model-evaluation-dataset.json 685409d4fc2b9c581634f26ce63141995818530d01ed03504af920667a8c2cfa
- reports\agent-conversation-m4.2e-contract-v4-20261213\mapping.json 218bec4d76679cd6ea734a82570b235e2cb9bdf767ff92c61e369f88a038e46d