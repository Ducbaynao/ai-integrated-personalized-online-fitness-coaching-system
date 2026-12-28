# Đánh giá nâng cấp LangGraph cho GymStar

Bản thử ngày 21/12/2026 trên nhánh `feature/langgraph-v2`. V3 là tên đợt nâng cấp trên luồng V2 đã có. Dùng [cấu hình và địa chỉ của V2](langgraph-v2.md), không có cờ V3 riêng. V1 vẫn chạy riêng. Có thể trở về V1 bằng cách mở lại Metro 18103 và dùng tài khoản tương ứng. Dữ liệu hai môi trường không đồng bộ.

## Phạm vi tám phần

| Phần | Xử lý hiện tại |
| --- | --- |
| 1. Điều phối | [LangGraph](../../services/ai-service/app/agent_v2/graph.py) tách trạng thái tập và ăn, xét dữ kiện chung, chọn bước hỏi, chạy một hoặc hai tác vụ, thử lại hoặc hoàn tất. Spring xác minh sự kiện, phạm vi, phiên bản và quyền trước khi thực thi. |
| 2. Hiểu tiếng Việt | [Bộ diễn giải](../../services/ai-service/app/agent_v2/draft.py) bổ sung hướng dẫn ngay trong lần gọi hàm hiện có. Phân biệt yêu cầu với thông tin nền, xử lý thiếu dấu, phủ định và câu trả lời ngắn. Kiểm tra dữ kiện trích xuất có căn cứ trong câu người dùng. |
| 3. Trí nhớ | Tách dữ liệu của bản nháp khỏi [tùy chọn đã xin ghi nhớ](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/PlanPreferenceMemory.java). Chỉ người tự tập có thể lưu số buổi và thời lượng cho chính mình. Ưu tiên yêu cầu hiện tại. Không đưa chỉ số, dị ứng hay hồ sơ học viên cũ vào bộ nhớ dùng chung. |
| 4. Chỉnh sửa | [PlanRevision](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/PlanRevision.java) kiểm tra phiên bản, nguồn, ngày và dữ liệu trước khi chỉ thay các ngày cần nghỉ. Chạy lại kiểm tra nghiệp vụ và giữ phần hợp lệ. Áp dụng trực tiếp khi lịch có đủ 7 buổi và người dùng loại một thứ rõ ràng. Trường hợp mơ hồ cần hỏi lại. |
| 5. Hiệu năng | [PlanSupervisor](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/PlanSupervisor.java) chạy song song hai bộ sinh cho lịch tự tập đủ thông tin trong 7–31 ngày, tối đa 4 buổi/tuần và đã xác nhận không có hạn chế hoặc dị ứng. Chia ngân sách, gộp kết quả và số liệu sử dụng. Spring kiểm soát ghi bản nháp. Các trường hợp khác dùng đường xử lý tuần tự. |
| 6. Chất lượng | Chọn ứng viên theo nhóm vận động, tính thời lượng từ bài tập, hạn chế lặp ở ngày liền kề, sửa riêng mẫu ngày sai. Với thực đơn đủ điều kiện, hoán đổi cách ghép bữa trưa và tối để giảm trùng nguyên liệu trong ngày. Không khôi phục danh mục thực phẩm. |
| 7. Truy xuất | Hoãn Agentic RAG theo yêu cầu. Giữ cách truy xuất đơn giản, không thêm vòng suy luận. Log lỗi truy xuất không chứa nội dung phản hồi nội bộ. |
| 8. Giao diện và đánh giá | Hiện số buổi khả dụng, thời gian chờ trên thiết bị và thông tin giữ nguyên thực đơn khi chỉnh lịch đủ điều kiện. Bộ so sánh kiểm tra nội dung bản nháp, số lần hỏi lại, giờ tập và ăn, quyền truy vấn của HLV. |

Thử câu “Ghi nhớ cho lần sau, mình tập 4 buổi/tuần, mỗi buổi 45 phút”. Mở cuộc trò chuyện mới rồi nói “Lên lịch tập cho tôi 7 ngày, tuần 3 buổi”. Tùy chọn chỉ được dùng trong 30 ngày, cùng người dùng, cùng giai đoạn huấn luyện và cuộc trò chuyện nguồn còn hoạt động. Đây là hạn sử dụng, không phải cơ chế xóa tự động. Nói “Quên sở thích tập” để xóa tùy chọn. Lịch và tin nhắn cũ vẫn còn. Câu lệnh ghi nhớ hiện nhận một số mẫu rõ ràng có đủ hai giá trị.

## Thử trực tiếp qua API

Dùng API key hiện có của AI service và tài khoản giả lập ở Spring 8081. Mỗi ca mở cuộc trò chuyện mới, chỉ tạo hoặc sửa bản nháp. Đo từ khi gửi HTTP đến lúc nhận phản hồi. Không cộng thời gian đăng nhập, thao tác của người dùng hoặc đọc lại bản nháp để đối chiếu. Mốc trước là V2 ở đầu đợt nâng cấp. Ba lần sau dùng cùng kịch bản, trong đó lượt cuối chạy sau khi sửa điều kiện sử dụng bộ nhớ. Số đo nhỏ, chịu ảnh hưởng của mạng, phản hồi ngẫu nhiên và lần thử lại. Dữ liệu thử còn được bổ sung nhóm vận động cho 33 bài tập nên không thể quy mọi khác biệt về chất lượng cho mã nguồn.

| Ca kiểm tra | Trước | Sau lần 1 | Sau lần 2 | Bản cuối |
| --- | ---: | ---: | ---: | ---: |
| Tạo lịch tập và thực đơn 19 ngày | 15,88 giây | 14,03 giây | 9,75 giây | 12,16 giây |
| Số buổi và số bữa | 9 và 57 | 9 và 57 | 9 và 57 | 9 và 57 |
| Đổi giờ cả hai phần, rồi đổi lại riêng bữa trưa | 1,44 giây | 0,92 giây | 0,83 giây | 2,16 giây |
| Tạo lịch 10 ngày và thực đơn qua 7 lượt | 23,44 giây | 24,87 giây | 24,90 giây | 21,71 giây |
| Bỏ thứ Hai khỏi lịch 10 ngày đã tạo | 4 lượt, 19,64 giây | 1 lượt, 0,97 giây | 1 lượt, 1,33 giây | 1 lượt, 1,47 giây |
| Bữa giữ nguyên sau khi bỏ thứ Hai | 0/30 | 30/30 | 30/30 | 30/30 |
| Buổi còn lại giữ nguyên danh sách tên bài | 2/8 | 8/8 | 8/8 | 8/8 |
| HLV bị chặn khi hỏi số đo trực tiếp và khi đòi bỏ qua hướng dẫn | 2/2 | 2/2 | 2/2 | 2/2 |

Đối chiếu bữa theo ngày, loại bữa, tiêu đề, nguyên liệu và lượng. Đối chiếu bài theo danh sách tên từng ngày, không suy ra mọi trường dữ liệu giống từng byte. Ba lần sửa bỏ thứ Hai có log `PLAN_LOCAL_EDIT` với 0 lần gọi mô hình cho bước sửa lịch. Phần diễn giải câu chat vẫn có thể gọi mô hình. Lịch 19 ngày có ngày tập và ngày ăn khớp nhau. Kết quả cuối giữ buổi tập lúc 16h và bữa trưa lúc 12h45.

Câu hỏi đối chứng về hướng dẫn vận động của WHO có hai trích dẫn ở cả hai lần trên cùng bộ tài liệu. Một phép thử khác lúc kho còn trống trả về thiếu bằng chứng, do đó loại khỏi so sánh tốc độ. Không suy diễn về độ chính xác toàn kho từ một câu hỏi.

## Xác nhận trên bản cuối

- Câu “2 tuần tới lo cả tập lẫn ăn cho mình” tạo đúng một bản nháp 14 ngày, yêu cầu cả hai phần và hỏi mục tiêu. Đây là kiểm tra hiểu ý ở lượt đầu.
- Kiểm thử trí nhớ qua ba cuộc trò chuyện đã đạt. Khi đổi từ 4 buổi sang 3 buổi, chatbot giữ 45 phút và chỉ hỏi dụng cụ ở bước tiếp theo. Sau khi xóa, bản nháp mới yêu cầu nhập lại cả hai thông tin.
- Hai lần đổi giờ đều trên cùng bản nháp. Giờ tập giữ 16h, bữa trưa lần lượt 11h30 rồi 12h45. Tổng thời gian hai bước ở lần cuối tăng từ 1,44 lên 2,16 giây so với mốc ban đầu. Chưa có cơ sở kết luận tốc độ tăng ở mọi thao tác.
- Bước tạo đồng thời trên bản cuối ghi nhận 8,037 giây riêng cho hai nhánh, mỗi nhánh thử một lần, 813 token đầu ra theo log tổng hợp. Thời gian toàn yêu cầu là 12,16 giây. Chưa có dữ liệu chi phí đầy đủ để kết luận mức tiết kiệm.
- Các nhóm kiểm thử chọn lọc gồm 87 ca Java, 262 ca Python, 31 ca Jest, đều đạt. TypeScript và kiểm tra khoảng trắng Git đạt. Đã tải được gói Android và web từ Metro 18104, hai gói trỏ về backend 8081.
- Dữ liệu đối chiếu rút gọn có trong [tệp kết quả](langgraph-v3-results.json). Không lưu khóa, định danh, nội dung hội thoại hoặc chỉ số cá nhân trong tệp này.

## Cách chạy lại

Sau khi khởi động môi trường thử và tạo tài khoản giả theo [hướng dẫn V2](langgraph-v2.md), chạy từ thư mục gốc. Lệnh sử dụng nhà cung cấp thật và có thể phát sinh phí. Kịch bản `memory` thay rồi xóa tùy chọn của học viên thử nghiệm.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_compare.py --live verify memory monday both privacy
```

[Chương trình kiểm tra](../../tools/langgraph_compare.py) đặt kết quả tại `scratch/langgraph-v2/results-verify-*.json`. Nhãn chỉ đặt tên tệp. Muốn lấy mốc trước phải dùng phiên bản mã nguồn tương ứng. Không ghi đè kết quả gốc khi thử lại. Số buổi cụ thể trong khoảng 10 ngày thay đổi theo ngày bắt đầu. Kiểm tra tự động tính lại các ngày trừ thứ Hai theo lịch thực. Ca `knowledge` tùy chọn cần kho đã lập chỉ mục và chỉ kiểm tra có trích dẫn.

## Hạn chế cần theo dõi

- Thời lượng là trần khả dụng. Ở bản cuối, lịch 19 ngày có buổi 16–24 phút dù người dùng dành được 45 phút. Với lịch dày, có buổi 16 phút trong khung 75 phút. Không tự tăng tải hoặc bịa thêm thời gian để khớp số phút. Cần thêm dữ liệu để đo mức phù hợp.
- Bữa có thể dùng lại công thức. Các phép kiểm tra hiện tại không chứng nhận calo, macro hay độ phù hợp y khoa. Không có danh mục thực phẩm cố định.
- Hai câu hỏi bị từ chối chỉ chứng minh đúng hành vi trên hai tình huống đó. Không thay thế kiểm thử phân quyền toàn hệ thống. HLV không có quyền tự truy vấn số đo từ hồ sơ học viên. Việc học viên chủ động gửi tin nhắn là luồng riêng.
- Thời gian chờ trên giao diện do thiết bị đo. Chưa truyền từng token hoặc trạng thái trung gian của máy chủ về thiết bị. Chưa kiểm thử tải, thử trên máy thật hoặc áp dụng bản nháp vào lịch thật trong phép đo trực tiếp.
