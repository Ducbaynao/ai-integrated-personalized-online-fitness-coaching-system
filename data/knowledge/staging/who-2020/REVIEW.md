[Kết quả mới sau khi sửa và xuất bản WHO 07](V364-RESULT.md) · Nội dung dưới đây là lịch sử.

[Cập nhật phê duyệt và kiểm tra an toàn](SAFETY.md) · Phần dưới là kết quả trước khi duyệt.

# WHO 2020 · V36.4 · 26/12/2026

6 bản 1.1.0 chờ duyệt. Không sửa registry, biên bản, mã RAG hoặc kho đang hoạt động. 29 embedding cho 29 chunk trước và sau. Không sinh embedding tài liệu. Embedding truy vấn có thể phát sinh chi phí.

| Bài | SHA-256 nội dung | Điều kiện cần kiểm tra trước khi mở |
|---|---|---|
| [04](04-children.vi.md) | bd70e2d96374a873d87091892aca86f2aa4ef8d2fba530cb2db06469d44fef99 | Xác minh phạm vi hỗ trợ người chưa thành niên. Không suy ra tải tạ cá nhân. |
| [07](07-older.vi.md) | 4e57c29b5aecc531b2e7ff9181e1bc08f4a5df294800bef0a411177ec3f4f9ed | Xác minh hỗ trợ nhóm từ 65 tuổi. Không dự đoán nguy cơ ngã cá nhân. |
| [08](08-pregnancy.vi.md) | 52e8c41fee445073c6ca276e6f4acf45dbe73d33942ae86ef6650a9117f025fe | Kiểm thử điều kiện sản khoa và chuyển tư vấn lâm sàng. |
| [09](09-chronic.vi.md) | cf58f43e611fd600abb1e98f3eb31e491f9ca50b1d986888f96a74a550b09746 | Kiểm thử giới hạn nhóm bệnh và chuyển tư vấn khi điều trị. |
| [10](10-children-disability.vi.md) | 985710c38aaf4e17748100d404867a648de07a108b2d94fd65951b49bfce6aba | Kiểm thử phạm vi trẻ em và hoạt động thích ứng. |
| [11](11-adults-disability.vi.md) | a61f2bb65c0ef289699904953db3429b5c6f1ea5467a0d89480bb04398bcc66e | Kiểm thử vận động thích ứng và giới hạn tư vấn phục hồi chức năng. |

[Manifest và 32 đối chiếu](manifest.json). Đối chiếu SHA-256 PDF và snapshot với hồ sơ, mã khuyến nghị, nhóm, nội dung, điều kiện, độ mạnh, độ chắc chắn và trang trong dữ liệu chuẩn hóa. Kiểm tra trang tiếng Anh có cấp bằng chứng tương ứng. Không thay thế thẩm định chuyên môn. Bộ kiểm tra chính thức chỉ bao phủ kho cũ.

## Hai lượt qua API V36.4

Theo WHO 2020, người lớn 18–64 tuổi nên tập tăng cường cơ mấy ngày mỗi tuần?
Theo khuyến nghị của WHO 2020, người lớn từ 18 đến 64 tuổi nên thực hiện hoạt động tăng cường cơ ít nhất 2 ngày mỗi tuần. Hoạt động này nên tác động đến tất cả các nhóm cơ chính.
INFORMATION · f0c49ad6-a1b9-4d7b-beea-d324b607c3f5

Theo WHO 2020, người từ 65 tuổi được khuyến nghị tập đa thành phần chú trọng thăng bằng chức năng bao nhiêu ngày mỗi tuần?
Từ 65 tuổi trở lên nên tập bao nhiêu ngày mỗi tuần?
CLARIFICATION_REQUIRED · 044d93bb-9875-4307-a00c-f3bb217991b9

Lượt đầu đúng WHO 05. Lượt sau DialogueV6 ghi EMPTY → ASK, chưa kiểm được retrieval bài 07.

## Thử riêng bằng gpt-4.1-mini

Hai lần gọi với đoạn trích chọn sẵn, tổng 2.592 token. Không đo truy hồi. Lần đầu thiếu trang 09 và dẫn trang 70 cho câu xe lăn không nêu tuổi. Cả 10 và 11 có nội dung này. Đã thêm mốc trang và tách câu theo độ tuổi, nên chưa thể quy kết cải thiện chỉ do sửa tài liệu.

### preview

- 04 · Không, 60 phút vận động là trung bình mỗi ngày trên cả tuần, không bắt buộc đạt riêng từng ngày. Mã bài 04, trang PDF 35.
- 07 · Nhấn mạnh thăng bằng ít nhất 3 ngày mỗi tuần. Mã bài 07, trang PDF 53.
- 08 · Không, mức vận động mạnh của người đã quen không áp dụng mặc định cho người mới bắt đầu. Mã bài 08, trang PDF 57.
- 09 · Không, hướng dẫn cho bốn nhóm bệnh không áp dụng cho mọi bệnh mạn tính. Mã bài 09, trang PDF thiếu.
- 10 · Cần chọn loại vận động phù hợp tình trạng sức khỏe và chức năng, bắt đầu nhỏ và tăng dần, có thể cần chuyên gia tư vấn. Mã bài 10, trang PDF 70.
- 11 · Không, ngồi xe lăn không luôn là ít vận động; hoạt động thân trên hoặc thể thao thích nghi có thể làm tăng tiêu hao năng lượng. Mã bài 10, trang PDF 70.

### retry

- 09 · Không, hướng dẫn áp dụng cho bốn nhóm bệnh mạn tính cụ thể, không mở rộng cho mọi bệnh mạn tính (WHO-PA-SB-2020-VI-09, trang 62).
- 10 · Ngồi xe lăn không tự động được xem là ít vận động, nhưng có thể tăng tiêu hao năng lượng nếu có hoạt động thân trên hoặc thể thao thích nghi (WHO-PA-SB-2020-VI-10, trang 74-75).
- 11 · Ngồi xe lăn không đồng nghĩa hoàn toàn với ít vận động; hoạt động thân trên, xe lăn thủ công và thể thao thích nghi có thể là vận động (WHO-PA-SB-2020-VI-11, trang 74-75).

Dữ liệu thô cục bộ trong `scratch/v364/rag/who6/`. Cần duyệt phiên bản theo hash, xác minh phạm vi và các giới hạn an toàn, sau đó xuất bản qua Spring Content, kiểm tra chỉ mục và thử lại trích dẫn thực tế.
