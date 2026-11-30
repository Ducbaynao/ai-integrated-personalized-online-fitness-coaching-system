# Kế hoạch Retest Tối thiểu Domain Live (`DOM-LIVE-02` & `DOM-LIVE-03`) — 29/11/2026

**Trạng thái:** `PROPOSED / AWAITING_OWNER_APPROVAL` (CHƯA cấp quyền chạy paid calls; phiên `agent-v1.0.3` hiện tại dừng ở `0` paid calls).  
**Phiên bản mã nguồn / prompt dự kiến retest:** `agent-v1.0.3` (`prompts.py`, `tools.py`, `model_adapter.py`, `loop.py`, `AiAgentConversationService.java`).  
**Mục tiêu duy nhất:** Xác minh trực tiếp trên model `gpt-4o-mini-2024-07-18` trong testbed cô lập rằng hai lỗi quan sát được ở đợt `domain-live-comp-20261129` đã được khắc phục khi chạy live:
1. `DOM-LIVE-02`: với câu trả lời `INFORMATION` chỉ dựa trên domain tools (`get_progress_summary(14)` + `get_availability(7)`), model trả `citedChunkKeys = []` thay vì sao chép `progress:...` / `schedule_window:...` và đạt `SUCCEEDED / INFORMATION / DOMAIN_DATA_OBSERVED`.
2. `DOM-LIVE-03`: với câu hỏi gồm cả lịch sử 14 ngày và lịch tập 7 ngày tới, model gọi đủ `get_current_plan` (`NOT_FOUND`), `get_progress_summary(14)` (`daysSinceLastWorkout=null`), **và** `get_availability(7)` (`OK`) thay vì suy từ `adherence.upcomingCount=0` của `get_progress_summary`.

---

## 1. Giới hạn phạm vi & Ngân sách (Nghiêm ngặt)

| Tham số | Giá trị phê duyệt đề xuất | Ghi chú |
|---|---|---|
| Cases được phép chạy | **Chỉ `DOM-LIVE-02` và `DOM-LIVE-03`** (`--cases DOM-LIVE-02,DOM-LIVE-03`) | `DOM-LIVE-01`, `AG02-DEV-015` (đã PASS ở `domain-live-comp-20261129`) và `AG02-DEV-016` (`0` calls) **không** chạy lại paid calls |
| Agent turns tối đa | **`2` turns** (`--max-turns 2`) | Tối đa `1` turn cho `DOM-LIVE-02` + `1` turn cho `DOM-LIVE-03` |
| OpenAI requests tối đa | **`8` requests** bao gồm retry (`--max-requests 8`) | Ước tính danh nghĩa ~`6–7` requests (`DOM-LIVE-02`: 3 reqs; `DOM-LIVE-03`: 4 reqs), cộng dư địa tối đa cho `max_retries=1` |
| Ngân sách mới tối đa | **`+$0.004000`** (`--max-cost-usd 0.004`) | Thực tế đợt 4 cases trước hết `$0.00202215` (`9` reqs) nên 2 cases dự kiến ~`$0.0012–$0.0016` |
| Cohere calls / OpenAI embeddings | **`0` Cohere / `0` OpenAI embeddings** | Giữ Cohere tại `$0.060000 / $0.100000` |
| Model & tham số cố định | `gpt-4o-mini-2024-07-18`, `max_completion_tokens=800`, `max_retries=1` | Không đổi model, không mở `AI_AGENT_PROPOSALS_ENABLED` (`false`), không publish `DRAFT`, không mở holdout |
| Upstream endpoint | `https://api.openai.com/v1/chat/completions` qua proxy `MeteringLedgerProxy` | Ghi `intent` + `os.fsync` trước dispatch, `outcome` + `os.fsync` ngay sau phản hồi |

---

## 2. Cơ sở ngân sách mang sang từ đợt trước

Số liệu giữ nguyên tách bạch phần đã đo và phần `UNKNOWN`:
- **Historical verified OpenAI (`27/11/2026`):** **`$0.036246`** (`0` `UNKNOWN`).
- **Wave 1 (`domain-live-comp-20261129`, `29/11/2026`):** **`$0.00202215`** chính xác (`9` requests, `10,161` in + `830` out = `10,991` tokens, `0` retries, `0` `UNKNOWN`).
- **Tổng verified OpenAI đã đo (`historical + wave 1`):** **`$0.03826815`** (làm tròn 6 chữ số: **`$0.038268`**).
- **Khoản giữ chỗ bảo thủ `task-225` (trạng thái vẫn `UNKNOWN`, chưa quy thuộc riêng):** **`$0.00287970`** chính xác (org CSV `28/11 UTC`; làm tròn 6 chữ số: **`$0.002880`**).
- **Tổng kiểm soát ngân sách trước retest:** **`$0.04114785`** chính xác (`$0.03826815 + $0.00287970`; hiển thị làm tròn **`$0.041148`**) trên trần **`$0.500000`**.
- **Trần tối đa sau retest (nếu chạm hết cap `+$0.004`):** **`$0.04514785`** (`~$0.045148 / $0.500000`).

*(Lưu ý kỹ thuật về flag CLI: `--prior-cumulative-usd 0.041148` ghi nhận đúng tổng kiểm soát ngân sách mang sang trước đợt mới gồm cả historical verified `$0.036246`, wave 1 `$0.00202215` và giữ chỗ bảo thủ `task-225` `$0.00287970`. Trong báo cáo sau chạy, tách riêng 3 thành phần này và không gộp làm thay đổi số `historical_task225_status=UNKNOWN`.)*

---

## 3. Điều kiện dừng & Chính sách an toàn

1. **Preflight bắt buộc ngay trước lượt paid đầu tiên:** `tools/run_domain_agent_eval.py` chạy `preflight` + SQL dry-run `ROLLBACK` + bộ kiểm tra quyền 0-chi-phí trước bất kỳ request nào tới OpenAI.
2. **Dừng ngay lập tức** (không retry vượt giới hạn, không chạy case tiếp theo) nếu xảy ra bất kỳ điều kiện nào:
   - Xuất hiện bản ghi `usage_status = UNKNOWN` hoặc `DISPATCHED_PENDING`.
   - Chạm `--max-turns 2`, `--max-requests 8`, `--max-cost-usd 0.004`, hoặc trần `$0.500000`.
   - Lỗi hạ tầng / Docker / cổng mạng / xác thực preflight fail.
3. **Cấm tuyệt đối:** không tự mở đợt chạy lại thứ hai nếu một trong 2 case vẫn thất bại; không chạm DB đang dùng; không sửa `reports/evaluation/domain-live-20261129/` hay `reports/evaluation/domain-live-comp-20261129/`; mọi thay đổi chỉ đọc/ghi trên thư mục report mới riêng (ví dụ `reports/evaluation/domain-live-retest-20261129`).

---

## 4. Bằng chứng bắt buộc phải thu thập & tiêu chí đánh giá

Sau khi chạy xong (nếu được chủ dự án phê duyệt), báo cáo kết quả bắt buộc đối chiếu trực tiếp từ JSON/JSONL thật:
- **Telemetry & chi phí:** số requests thực, retries, tokens, USD từng request trong `provider-requests.jsonl`, `usage-and-cost-summary.json` (`unknown_requests=0`, `cohere_calls=0`).
- **Kiểm tra mutation & sạch hạ tầng:** `db-mutation-check.json` (`zero_business_mutations=true`), tắt và xóa sạch container tạm (`ag-dom-eval-15435`) và đóng các cổng test (`15435/18001/18081/18099`).
- **`DOM-LIVE-02` PASS nếu:** gọi `get_progress_summary(14)` (`OK`) và `get_availability(7)` (`OK`), `citedChunkKeys=[]` ở phản hồi raw từ model, `runStatus=SUCCEEDED`, `resultType=INFORMATION`, `answerBasis=DOMAIN_DATA_OBSERVED`, `citations=[]`, nêu đúng múi giờ `Asia/Ho_Chi_Minh` và số liệu `daysSinceLastWorkout=3`, `scheduledCount=2` (nhất quán 3 ngày thực tế từ `29/11` trở đi hoặc 2 buổi tương lai).
- **`DOM-LIVE-03` PASS nếu:** gọi `get_current_plan` (`NOT_FOUND`), `get_progress_summary(14)` (`OK`), **và `get_availability(7)` (`OK`)**, trả `citedChunkKeys=[]`, `runStatus=SUCCEEDED`, `resultType=INFORMATION`, giữ `daysSinceLastWorkout` là chưa xác định/`null` (không biến thành `0`), nêu rõ `scheduledCount=0` trong 7 ngày tới là từ kết quả thực của `get_availability(7)`.

---

## 5. Lệnh dự kiến (CHỈ chạy sau khi chủ dự án phê duyệt bằng văn bản)

```powershell
.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py `
  --mode live-compensation `
  --run-dir reports\evaluation\domain-live-retest-20261129 `
  --cases DOM-LIVE-02,DOM-LIVE-03 `
  --max-turns 2 `
  --max-requests 8 `
  --max-cost-usd 0.004 `
  --prior-cumulative-usd 0.041148
```
