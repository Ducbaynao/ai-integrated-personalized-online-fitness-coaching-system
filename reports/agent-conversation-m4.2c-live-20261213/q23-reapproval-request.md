**[Live Smoke đã hoàn tất về kỹ thuật](live-smoke-summary.md)**. Câu 1 v1, câu 2 và 3 cv13-v2. Đã khóa 10/10 request.

## Ghi nhận trước phiên v2

# Đề nghị mới • Chưa được phê duyệt

[Phiên cũ](live-smoke-summary.md) khóa ở 6/8 request, dự phòng 7.317 micro-USD. Usage đã biết 1.935 token tương ứng 0,0004539 USD, chưa gồm lượt đầu thiếu usage có dự phòng 2.439 micro-USD. Không cộng lại khoản này vào tổng reserved. Không dùng tiếp hai request còn lại.

Đề nghị một phiên riêng OpenAI gpt-6-luna Semantic Shadow QA cv13-v2, chạy lại [câu 2](q2-live-result.md) rồi [câu 3](q3-live-result.md), không câu 1. 2 count và 2 generation tối đa, không retry. Policy SHA256 826b03db1782800f6721ee2b5146ac9d6dd5705dcccf08fa5ce7a8e0acea3e44. Key QA riêng chỉ nhập tại máy. Không dữ liệu thật hoặc mutation. Dừng ở lỗi kỹ thuật đầu, hết quyền, hết hạn hoặc vượt quota.

[OpenAI](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens) xác nhận count miễn phí. [Giá chuẩn](https://developers.openai.com/api/docs/pricing) 0,10/0,50 USD mỗi triệu input/output. [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) hỗ trợ giới hạn đề xuất. 16.384 input và 1.600 output, làm tròn 2.439 micro-USD/lượt sinh. Bổ sung tối đa 4.878 micro-USD và 4 HTTP. Tổng mới 10 HTTP, 12.195 micro-USD = 0,012195 USD, vượt trần cũ. Đề nghị trần cộng dồn 0,015 USD. Không mở nếu chưa đồng ý rõ ràng. Không chạy tập mở rộng.
