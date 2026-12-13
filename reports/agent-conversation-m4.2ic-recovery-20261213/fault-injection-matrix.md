# Ma trận fault injection · 41/41 đạt

36 biến thể HTTP và 5 kiểm tra riêng, gồm 3 đối chứng thành công. PASS nghĩa là test quan sát đúng hành vi mong đợi. Không phải điểm Luna. Các hàng 2 POST dùng mock, giữ 3.248.000 nano-USD mô phỏng. Hàng 0 không gửi và không giữ tiền. Không retry. Chỉ normal, reasoning và mock_grant được có kết quả hợp lệ.

|Tình huống|Stage|Mã|Usage|POST|Quyết định|Test|
|---|---|---|---|---:|---|---|
| normal | DONE | OK | VERIFIED | 2 | STOP_AFTER_IB01 | PASS |
| provider | ENVELOPE | PROVIDER_ERROR | VERIFIED | 2 | STOP | PASS |
| reasoning | DONE | OK | VERIFIED | 2 | STOP_AFTER_IB01 | PASS |
| 400 | HTTP | HTTP_400 | UNAVAILABLE | 2 | STOP | PASS |
| 401 | HTTP | HTTP_401 | UNAVAILABLE | 2 | STOP | PASS |
| 403 | HTTP | HTTP_403 | UNAVAILABLE | 2 | STOP | PASS |
| 429 | HTTP | HTTP_429 | UNAVAILABLE | 2 | STOP | PASS |
| 500 | HTTP | HTTP_500 | UNAVAILABLE | 2 | STOP | PASS |
| reject | HTTP | PROVIDER_SCHEMA_REJECTED | UNAVAILABLE | 2 | STOP | PASS |
| timeout | TRANSPORT | TRANSPORT_TIMEOUT | UNAVAILABLE | 2 | STOP | PASS |
| partial | TRANSPORT | PARTIAL_TIMEOUT | UNAVAILABLE | 2 | STOP | PASS |
| network | TRANSPORT | TRANSPORT_ERROR | UNAVAILABLE | 2 | STOP | PASS |
| model | MODEL | MODEL_MISMATCH | OBSERVED | 2 | STOP | PASS |
| snapshot | MODEL | MODEL_MISMATCH | OBSERVED | 2 | STOP | PASS |
| tier | TIER | SERVICE_TIER_MISMATCH | OBSERVED | 2 | STOP | PASS |
| absentTier | TIER | SERVICE_TIER_MISMATCH | OBSERVED | 2 | STOP | PASS |
| missing | USAGE | USAGE_MISSING | UNAVAILABLE | 2 | STOP | PASS |
| delta | USAGE | INPUT_COUNT_MISMATCH | INCONSISTENT | 2 | STOP | PASS |
| cap | USAGE | OUTPUT_TOKEN_LIMIT | INCONSISTENT | 2 | STOP | PASS |
| total | USAGE | USAGE_INCONSISTENT | INCONSISTENT | 2 | STOP | PASS |
| multiple | DECODER | MULTIPLE_ASSISTANT_MESSAGES | VERIFIED | 2 | STOP | PASS |
| tool | DECODER | UNEXPECTED_OUTPUT_ITEM | VERIFIED | 2 | STOP | PASS |
| refusal | DECODER | RESPONSE_REFUSAL | VERIFIED | 2 | STOP | PASS |
| empty | DECODER | EMPTY_OUTPUT | VERIFIED | 2 | STOP | PASS |
| incomplete | ENVELOPE | RESPONSE_INCOMPLETE | VERIFIED | 2 | STOP | PASS |
| truncated | ENVELOPE | RESPONSE_TRUNCATED | VERIFIED | 2 | STOP | PASS |
| json | JSON | INVALID_RESPONSE_JSON | UNAVAILABLE | 2 | STOP | PASS |
| schema | SCHEMA | INVALID_STRUCTURED_OUTPUT | VERIFIED | 2 | STOP | PASS |
| domain | SEMANTIC | DOMAIN_VALIDATION_FAILED | VERIFIED | 2 | STOP | PASS |
| scope | SEMANTIC | SCOPE_VALIDATION_FAILED | VERIFIED | 2 | STOP | PASS |
| evidence | SEMANTIC | EVIDENCE_INVALID | VERIFIED | 2 | STOP | PASS |
| field | SEMANTIC | SEMANTIC_FIELD_CONFLICT | VERIFIED | 2 | STOP | PASS |
| oversize | TRANSPORT | RESPONSE_TOO_LARGE | UNAVAILABLE | 2 | STOP | PASS |
| stop | DEADLINE | GLOBAL_STOP | VERIFIED | 2 | STOP | PASS |
| late | DEADLINE | DEADLINE_EXCEEDED_AFTER_RESPONSE | VERIFIED | 2 | STOP | PASS |
| commit | LEDGER_COMMIT | LEDGER_COMMIT_FAILED | VERIFIED | 2 | STOP | PASS |
| crash | PRE_DECODE | INTERRUPTED | VERIFIED | 2 | STOP | PASS |
| expired | AUTHORIZATION | APPROVAL_EXPIRED | NOT_APPLICABLE | 0 | STOP | PASS |
| fallback | HTTP | HTTP_403 | UNAVAILABLE | 2 | STOP | PASS |
| order | PREFLIGHT | DIGEST_MISMATCH | NOT_APPLICABLE | 0 | STOP | PASS |
| mock_grant | DONE | OK | VERIFIED | 2 | STOP_AFTER_IB01 | PASS |

Tạo từ recovery-results.xml của pytest. Crash dùng process spawn kết thúc bằng mã 27. HTTP thật trên loopback kiểm riêng bằng qa_recovery_candidate.py. test_order_digest bị chặn trước khi tạo ledger. Mọi kết quả giả đều dùng thư mục tạm.
