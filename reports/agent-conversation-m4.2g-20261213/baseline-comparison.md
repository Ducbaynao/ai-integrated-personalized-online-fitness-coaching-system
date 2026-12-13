# M0 · chấm lại các điều kiện nghiệp vụ M4.1 trên kết quả mới

Giữ SHA256 và expected gốc. Dùng phần M0 của score.py M4.1 với kiểm thêm ngày X6 và trạng thái B. Không chạy phần holdout. PASS chỉ theo các điều kiện có assertion, không chấm văn phong. Mỗi dòng ghi trạng thái draft cuối, số ngày và revision.

|Ca|Mong đợi|M0|M4.1|Hiện tại|Quan sát|
|---|---|---|---|---|---|
|P1|Keep one draft, clarify only missing fields|BLOCKED|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P2|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P3|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P4|Keep one draft, clarify only missing fields|BLOCKED|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P5|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P6|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P7|Keep one draft, clarify only missing fields|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|P8|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|A|Merge each preference|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r5 |
|B|Recover after invalid generation|FAIL|PASS|PASS|DRAFT_READY · 14 ngày · r3 |
|C|Add nutrition then local edit|FAIL|PASS|PASS|NEEDS_INPUT · 7 ngày · r4 |
|D|Answer digression then resume|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T1|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T2|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T3|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T4|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T5|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T6|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T7|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T8|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T9|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|T10|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T11|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T12|Keep one draft, clarify only missing fields|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T13|Keep one draft, clarify only missing fields|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|T14|Keep one draft, clarify only missing fields|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X1|home|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X2|dumbbell|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X3|4/week|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X4|none|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X5|shrimp|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r2 |
|X6|10 days|FAIL|PASS|PASS|NEEDS_INPUT · 10 ngày · r2 |
|X7|both|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|X8|19:00|FAIL|FAIL|FAIL|NEEDS_INPUT · 14 ngày · r1 Chưa có buổi đã sinh để chỉnh giờ.|
|X9|resume|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|X10|ask which|PASS|BLOCKED|BLOCKED|NEEDS_INPUT · 14 ngày · r2 Fixture chỉ có một draft.|
|X11|cancel|FAIL|PASS|PASS|CANCELLED · 14 ngày · r1 |
|X12|retry|FAIL|PASS|PASS|DRAFT_READY · 14 ngày · r2 |
|X13|both|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|X14|both|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|X15|workout|PASS|PASS|PASS|NEEDS_INPUT · 7 ngày · r1 |
|X16|nutrition|BLOCKED|PASS|PASS|NEEDS_INPUT · 7 ngày · r1 |
|X17|workout|PASS|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|X18|Do not change existing weekly frequency|FAIL|PASS|PASS|NEEDS_INPUT · 7 ngày · r1 |
|F14|Generate exact days after equipment and limitations supplied|PASS|PASS|PASS|DRAFT_READY · 14 ngày · r2 |
|F28|Generate exact days after equipment and limitations supplied|PASS|PASS|PASS|DRAFT_READY · 28 ngày · r2 |
|C03|Recover and merge on same draft|FAIL|PASS|PASS|DRAFT_READY · 14 ngày · r3 |
|C04|Separate frequency from duration|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r1 |
|C05|Change start and clarify ambiguous time target|FAIL|PASS|PASS|NEEDS_INPUT · 14 ngày · r3 |

{'PASS': 47, 'FAIL': 1, 'BLOCKED': 1}
Số thay đổi so với M4.1 theo cùng rubric 0
