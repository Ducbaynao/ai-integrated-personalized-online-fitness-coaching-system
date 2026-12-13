# IB01–IB20 · bằng chứng từng câu

Thứ tự hiển thị là ý định, miền, thao tác, phạm vi, slot và quyết định hỏi. Dùng kết quả sau validator. Ngoài nhãn cần review, chưa đủ để kết luận bịa.

## IB01 · Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.

IB01 · count 805, generation UNKNOWN_USAGE

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"CREATE","domain":"WORKOUT","operation":"CREATE","scope":"PLAN","clarify":true,"slots":["goal=GAIN","days=35","frequency=3","location=HOME"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · frequency=3, goal=GAIN, location=HOME, days=35 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · frequency=3, goal=GAIN, location=HOME, days=35 · hỏi lại | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB02 · Mình cần thực đơn chay cho chín ngày tới.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"CREATE","domain":"MEALS","operation":"CREATE","scope":"PLAN","clarify":true,"slots":["diet=VEG","days=9"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · MEALS · UPDATE · MEALS · days=9 · không hỏi | ∅ | ∅ | diet=VEG | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · MEALS · UPDATE · MEALS · days=9 · hỏi lại | ∅ | ∅ | diet=VEG | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB03 · Tập và ăn để giảm mỡ trong 28 ngày, khởi động từ tuần tới.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"CREATE","domain":"BOTH","operation":"CREATE","scope":"PLAN","clarify":true,"slots":["goal=LOSS","days=28","start=NEXT_WEEK"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · days=28 · không hỏi | ∅ | ∅ | goal=LOSS, start=NEXT_WEEK | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · days=28 · hỏi lại | ∅ | ∅ | goal=LOSS, start=NEXT_WEEK | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB04 · Sửa thành 07:25 giúp mình.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"session":["5"],"time":["07:00"]},"target":"SESSION","scope":"SESSION","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"UPDATE","domain":"WORKOUT","operation":"CHANGE_TIME","scope":"SESSION","clarify":false,"slots":["time=07:25"],"needSemantic":false,"correction":true,"retained":["session=5"]}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB05 · Sửa thành 07:25 giúp mình.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"MEALS","pending":true,"waiting":null,"confirmed":{},"temporary":{"meal":["BREAKFAST"],"time":["08:00"]},"target":"MEAL","scope":"MEAL","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"UPDATE","domain":"MEALS","operation":"CHANGE_TIME","scope":"MEAL","clarify":false,"slots":["time=07:25"],"needSemantic":false,"correction":true,"retained":["meal=BREAKFAST"]}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB06 · Sửa thành 07:25 giúp mình.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"UPDATE","domain":"UNKNOWN","operation":"CHANGE_TIME","scope":"UNKNOWN","clarify":true,"slots":["time=07:25"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · time=07:25 · hỏi lại | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB07 · Chọn phương án số hai nha.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":"PLAN_CHOICE","confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"MANY","reference":"UNRESOLVED"}`

Nhãn `{"intent":"INFORM","domain":"WORKOUT","operation":"INFORM","scope":"PLAN","clarify":false,"slots":["ordinal=2"],"needSemantic":false}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB08 · Chọn phương án số hai nha.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"MEALS","pending":true,"waiting":"DISH_CHOICE","confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"ONE","reference":"UNRESOLVED"}`

Nhãn `{"intent":"INFORM","domain":"MEALS","operation":"INFORM","scope":"DISH","clarify":false,"slots":["ordinal=2"],"needSemantic":false}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB09 · Chọn phương án số hai nha.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"INFORM","domain":"UNKNOWN","operation":"INFORM","scope":"UNKNOWN","clarify":true,"slots":["ordinal=2"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ordinal=2 | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB10 · Không phải 5, chỉ 2 buổi mỗi tuần thôi.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"frequency":["5"]},"target":"PLAN","scope":"PLAN","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"INFORM","domain":"WORKOUT","operation":"INFORM","scope":"PLAN","clarify":false,"slots":["frequency=2"],"needSemantic":true,"negation":true,"correction":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · frequency=2 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · frequency=2 · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB11 · Đừng dùng tạ, ở đây có ghế tập.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"INFORM","domain":"WORKOUT","operation":"INFORM","scope":"PLAN","clarify":false,"slots":["equipment=BENCH","!equipment=WEIGHTS"],"needSemantic":true,"negation":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · equipment=BENCH · không hỏi | ∅ | ∅ | !equipment=WEIGHTS | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · equipment=BENCH · hỏi lại | ∅ | ∅ | !equipment=WEIGHTS | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB12 · Chất xơ hòa tan khác loại không hòa tan ra sao?

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"READ","domain":"KNOWLEDGE","operation":"READ","scope":"UNKNOWN","clarify":false,"slots":[],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB13 · Tập lại sau ba tháng nghỉ nên bắt đầu thế nào?

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"READ","domain":"KNOWLEDGE","operation":"READ","scope":"UNKNOWN","clarify":false,"slots":["return=YES","breakMonths=3"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | READ · WORKOUT · READ · PLAN · ∅ · hỏi lại | ∅ | ∅ | breakMonths=3, return=YES | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | READ · WORKOUT · READ · PLAN · ∅ · hỏi lại | ∅ | ∅ | breakMonths=3, return=YES | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB14 · Thứ ba tuần sau đi công tác, thứ sáu lại rảnh.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"days":["14"]},"target":"PLAN","scope":"PLAN","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"AVAILABILITY","domain":"WORKOUT","operation":"AVAILABILITY","scope":"PLAN","clarify":false,"slots":["busy=TUE","free=FRI"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · preferredWeekdays=FRIDAY · không hỏi | ∅ | ∅ | busy=TUE, free=FRI | preferredWeekdays=FRIDAY |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · WORKOUT · UNKNOWN · PLAN · ∅ · hỏi lại | ∅ | ∅ | busy=TUE, free=FRI | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · AVAILABILITY_WITHOUT_ACTION. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB15 · Dời buổi thứ bảy sang chủ nhật, giờ như cũ.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"days":["21"]},"target":"PLAN","scope":"PLAN","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"UPDATE","domain":"WORKOUT","operation":"MOVE","scope":"SESSION","clarify":true,"slots":["keep=time"],"needSemantic":true,"source":"SAT","destination":"SUN"}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · SESSION · preferredWeekdays=SUNDAY · không hỏi | ∅ | ∅ | keep=time | preferredWeekdays=SUNDAY |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · SESSION · preferredWeekdays=SUNDAY · hỏi lại | ∅ | ∅ | keep=time | preferredWeekdays=SUNDAY |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · AMBIGUOUS_SCOPE. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB16 · Bỏ plank, thêm một bữa phụ và vẫn giữ bữa sáng.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"UPDATE","domain":"BOTH","operation":"REMOVE","scope":"EXERCISE","clarify":true,"slots":["remove=plank","add=snack","keep=BREAKFAST"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · MEALS · UPDATE · MEAL · ∅ · không hỏi | ∅ | ∅ | add=snack, keep=BREAKFAST, remove=plank | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · MEALS · UPDATE · MEAL · ∅ · hỏi lại | ∅ | ∅ | add=snack, keep=BREAKFAST, remove=plank | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · UPDATE_WITHOUT_TARGET. Merge D không có dữ liệu. C điều chỉnh quyết định hỏi lại.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB17 · Tăng cá hồi lên 135g ở bữa tối ngày 6.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"UNKNOWN","pending":false,"waiting":null,"confirmed":{},"temporary":{},"target":"UNKNOWN","scope":"PLAN","drafts":"NONE","reference":"NONE"}`

Nhãn `{"intent":"UPDATE","domain":"MEALS","operation":"PORTION","scope":"DISH","clarify":true,"slots":["meal=DINNER","day=6","food=SALMON","grams=135"],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UNKNOWN · MEALS · UNKNOWN · MEAL · ∅ · không hỏi | ∅ | ∅ | day=6, food=SALMON, grams=135, meal=DINNER | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UNKNOWN · MEALS · UNKNOWN · MEAL · ∅ · không hỏi | ∅ | ∅ | day=6, food=SALMON, grams=135, meal=DINNER | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB18 · tap o nha 25 phut moi lan

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"days":["10"]},"target":"PLAN","scope":"PLAN","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"INFORM","domain":"WORKOUT","operation":"INFORM","scope":"PLAN","clarify":false,"slots":["location=HOME","minutes=25"],"needSemantic":false}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · minutes=25, location=HOME · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · minutes=25, location=HOME · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB19 · Tiep tuc phan thuc don dang ban nhe.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"MEALS","pending":true,"waiting":null,"confirmed":{},"temporary":{"diet":["VEG"],"days":["7"]},"target":"PLAN","scope":"PLAN","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"RESUME","domain":"MEALS","operation":"RESUME","scope":"PLAN","clarify":false,"slots":[],"needSemantic":true,"retained":["diet=VEG","days=7"]}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | RESUME · MEALS · RESUME · MEALS · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | RESUME · MEALS · RESUME · MEALS · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.

## IB20 · Dừng phần sửa giờ, để nguyên lịch nhé.

Live NOT RUN · chỉ replay A/C

Ngữ cảnh tổng hợp `{"today":"2026-12-13","timezone":"Asia/Ho_Chi_Minh","domain":"WORKOUT","pending":true,"waiting":null,"confirmed":{},"temporary":{"session":["3"],"time":["16:00"]},"target":"SESSION","scope":"SESSION","drafts":"ONE","reference":"SELECTED"}`

Nhãn `{"intent":"CANCEL","domain":"WORKOUT","operation":"CANCEL","scope":"SESSION","clarify":false,"slots":[],"needSemantic":true}`

| Arm | Diễn giải | Giữ từ context | Loại | Thiếu | Ngoài nhãn | Kết quả |
|---|---|---|---|---|---|---|
| A | UPDATE · WORKOUT · UPDATE · PLAN · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| B | Không có output đủ điều kiện | — | — | — | — | N/A |
| C | UPDATE · WORKOUT · UPDATE · PLAN · ∅ · không hỏi | ∅ | ∅ | ∅ | ∅ |  FAIL |
| D | Không có output đủ điều kiện | — | — | — | — | N/A |

C · DIRECT. Merge D không có dữ liệu. A và C cùng quyết định hỏi lại hoặc cùng bỏ qua.

Không đủ bằng chứng để đối chiếu bốn arm. Nguyên nhân semantic UNKNOWN.
