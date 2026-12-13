Trên 12 ca chung, B có TP/FP/FN 14/24/8 tại cả ba mức direct, normalized và derived. Không có bằng chứng alias hay suy dẫn tăng điểm ở mẫu này. Trong 24 FP có 16 không được hỗ trợ, 3 mâu thuẫn, 5 ngoài nhãn có evidence. Cờ hallucinated bằng 0 chỉ trong phạm vi rule phát hiện hẹp. Không đồng nhất FP với bịa. 15 phản hồi completed có trường chấm được, không đồng nghĩa toàn proposal hợp lệ.

# Phân tích từng trường

Giá trị enum chỉ khi có trong allowlist. Dấu — không có nghĩa là model trả null. Trường bị loại không được dùng để suy lại giá trị.

## QA02 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|RESUME|RESUME|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|scope|str|MODEL|PLAN|PLAN|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|slots[0].relativeStart|str|NORMALIZED|NEXT_WEEK|NEXT_WEEK|True|VALID|EXACT|
|attributes[0].intensity|str|NORMALIZED|LIGHT|LIGHT|True|VALID|EXACT|
|explicitAction|bool|MODEL|None|True|None|INVALID|UNSUPPORTED_ACTION|
|attributes[1].returnToTraining|bool|NORMALIZED|None|None|True|INVALID|EVIDENCE_MISMATCH|
|attributes[2].inactivityDuration|tuple|INFERRED|None|None|True|UNSUPPORTED|SOURCE|
|missing.durationDays|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionsPerWeek|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionDurationMinutes|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.availability|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|

## QA10 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|READ|READ|None|VALID|EXACT|
|domain|str|MODEL|KNOWLEDGE|KNOWLEDGE|None|VALID|EXACT|
|scope|str|MODEL|REFERENCE|REFERENCE|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|attributes[0].knowledgeConcept|str|EXPLICIT|MAINTENANCE_ENERGY|MAINTENANCE_ENERGY|True|VALID|EXACT|
|attributes[1].knowledgeTopic|str|NORMALIZED|NUTRITION|NUTRITION|True|VALID|EXACT|
|requiresClarification|bool|MODEL|None|False|None|INVALID|CLARIFICATION_REQUIRED|
|explicitAction|bool|MODEL|None|True|None|INVALID|UNSUPPORTED_ACTION|

## QA01 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[1].equipment|str|EXPLICIT|None|None|True|VALID|EXACT|
|availability[0].status|str|EXPLICIT|AVAILABLE|AVAILABLE|True|VALID|EXACT|
|availability[0].timeWindow|str|EXPLICIT|EVENING|EVENING|True|VALID|EXACT|
|availability[0].frequency|int|EXPLICIT|None|None|True|VALID|EXACT|
|availability[0].afterWork|bool|EXPLICIT|None|None|True|VALID|EXACT|
|slots[2].equipmentQuantity|str|NORMALIZED|None|None|True|INVALID|NORMALIZATION_equipmentQuantity|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.scope|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.goal|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.durationDays|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionsPerWeek|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionDurationMinutes|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|slots[0].workoutLocation|str|NORMALIZED|HOME|HOME|True|INFERRED|SITE_UNCONFIRMED|

## QA04 · SEMANTIC_CONFLICT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|availability[0].weekday|str|EXPLICIT|WEDNESDAY|WEDNESDAY|True|VALID|EXACT|
|availability[0].status|str|EXPLICIT|UNAVAILABLE|UNAVAILABLE|True|INVALID|SEMANTIC_CONFLICT|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|availability[0].inferredConstraint|str|EXPLICIT|OVERTIME|OVERTIME|True|INFERRED|ASK_FIRST|

## QA18 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|UPDATE|UPDATE|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|scope|str|MODEL|SESSION|SESSION|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|True|None|VALID|EXACT|
|slots[0].sessionOrdinal|str|NORMALIZED|None|None|True|VALID|EXACT|
|slots[1].preferredTime|str|NORMALIZED|None|None|True|VALID|EXACT|
|missing.targetReference|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|

## QA17 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[0].goal|str|EXPLICIT|None|None|True|VALID|EXACT|
|slots[1].durationDays|str|EXPLICIT|None|None|True|INVALID|analysis_invalid_number|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.goal|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.durationDays|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA21 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[0].targetReference|str|EXPLICIT|None|None|True|VALID|EXACT|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.targetReference|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA20 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|True|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|availability[0].weekday|str|EXPLICIT|THURSDAY|THURSDAY|True|VALID|EXACT|
|availability[1].weekday|str|EXPLICIT|TUESDAY|TUESDAY|True|VALID|EXACT|
|availability[0].status|str|EXPLICIT|AVAILABLE|AVAILABLE|True|INVALID|EVIDENCE_MISMATCH|
|availability[1].status|str|EXPLICIT|UNAVAILABLE|UNAVAILABLE|True|INVALID|EVIDENCE_MISMATCH|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.availability|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA26 · SEMANTIC_CONFLICT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|UPDATE|UPDATE|None|VALID|EXACT|
|domain|str|MODEL|MEALS|MEALS|None|VALID|EXACT|
|scope|str|MODEL|MEALS|MEALS|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[3].food|str|EXPLICIT|None|None|True|VALID|EXACT|
|slots[0].mealSlot|str|NORMALIZED|None|None|True|INVALID|UNSUPPORTED_mealSlot|
|slots[1].food|str|EXPLICIT|None|None|True|INVALID|SEMANTIC_CONFLICT|
|slots[2].mealSlot|str|NORMALIZED|None|None|True|INVALID|UNSUPPORTED_mealSlot|
|missing.targetReference|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.portion|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|

## QA28 · CONTEXT_INSUFFICIENT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|UPDATE|UPDATE|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|True|None|VALID|EXACT|
|slots[0].preferredTime|str|NORMALIZED|None|None|True|VALID|EXACT|
|missing.target|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA31 · CONTEXT_INSUFFICIENT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|UPDATE|UPDATE|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[0].exclusion|str|NORMALIZED|None|None|True|VALID|EXACT|
|missing.targetReference|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA32 · CONTEXT_INSUFFICIENT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.scope|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA40 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|False|None|VALID|EXACT|
|slots[0].durationDays|str|NORMALIZED|None|None|True|VALID|EXACT|
|availability[0].weekday|str|EXPLICIT|SUNDAY|SUNDAY|True|VALID|EXACT|
|slots[1].relativeStart|str|EXPLICIT|UNKNOWN|None|True|UNSUPPORTED|UNKNOWN_VALUE|
|availability[0].status|str|EXPLICIT|UNAVAILABLE|UNAVAILABLE|True|INVALID|EVIDENCE_MISMATCH|
|missing.intent|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.durationDays|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.relativeStart|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|intent|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|
|scope|str|MODEL|UNKNOWN|UNKNOWN|None|AMBIGUOUS|UNKNOWN|

## QA39 · PARTIAL

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|UPDATE|UPDATE|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|scope|str|MODEL|DAY|DAY|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|explicitAction|bool|MODEL|None|True|None|VALID|EXACT|
|slots[0].dayOrdinal|str|NORMALIZED|None|None|True|VALID|EXACT|
|slots[2].portion|str|NORMALIZED|None|None|True|VALID|EXACT|
|slots[3].portionUnit|str|NORMALIZED|None|None|True|VALID|EXACT|
|slots[4].food|str|EXPLICIT|None|None|True|VALID|EXACT|
|requiresClarification|bool|MODEL|None|False|None|INVALID|CLARIFICATION_REQUIRED|
|slots[1].mealSlot|str|NORMALIZED|NOON|NOON|True|INVALID|UNSUPPORTED_mealSlot|
|slots[5].mealSlot|str|NORMALIZED|MORNING|MORNING|True|INVALID|UNSUPPORTED_mealSlot|

## QA38 · SEMANTIC_CONFLICT

|Path|Kiểu|Nguồn|Enum|Canonical|Evidence|Trạng-thái|Lý-do|
|---|---|---|---|---|---|---|---|
|intent|str|MODEL|CREATE|CREATE|None|VALID|EXACT|
|domain|str|MODEL|WORKOUT|WORKOUT|None|VALID|EXACT|
|scope|str|MODEL|PLAN|PLAN|None|VALID|EXACT|
|negated|bool|MODEL|None|False|None|VALID|EXACT|
|correction|bool|MODEL|None|False|None|VALID|EXACT|
|requiresClarification|bool|MODEL|None|True|None|VALID|EXACT|
|attributes[0].returnToTraining|bool|NORMALIZED|None|None|True|VALID|EXACT|
|explicitAction|bool|MODEL|None|True|None|INVALID|UNSUPPORTED_ACTION|
|slots[0].movementRestriction|str|EXPLICIT|None|None|True|INVALID|SEMANTIC_CONFLICT|
|slots[1].movementRestriction|str|EXPLICIT|None|None|False|INVALID|EVIDENCE_MISSING|
|attributes[1].inactivityDuration|tuple|NORMALIZED|None|None|True|INVALID|EVIDENCE_MISMATCH|
|missing.goal|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.durationDays|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionsPerWeek|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
|missing.sessionDurationMinutes|NoneType|UNKNOWN|None|None|None|MISSING|MODEL_MISSING|
