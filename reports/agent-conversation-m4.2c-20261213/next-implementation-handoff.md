# Next implementation handoff · M4.2C

Giữ live đóng. Cần bằng chứng giới hạn token toàn request Chat hoặc thiết kế lại endpoint có phép đếm tương ứng, kiểm tra schema, khóa danh tính phiên ngoài worker, giám sát quyền trong khi chờ và xác minh egress JVM. Sau đó mới xin duyệt A. Không dùng key production. Rà soát manifest độc lập trước blind.

Tái chạy bằng bản sao target/pom-m42c.xml tại services/backend, giữ output tách riêng. Tạo target/m42c-input.json bằng trường text trong fixtures.json. Maven offline với -Dqa.smoke=true -Dqa.python=<python venv tuyệt đối> -Dshadow.fixture=smoke -Duser.timezone=UTC, AI_EMBEDDING_PROVIDER=simulated, bỏ key, chạy AiPlanRangeAcceptIntegrationTest và ShadowParserExportTest. Dùng shadow_evaluator.evaluate với fixtures, target/m42c-parser.json và target/m42c-events.json.

Chỉ tích hợp semantic dưới dạng đề xuất có evidence. Resolver và source guard kiểm lại quyền, revision, đích, phủ định, yêu cầu xác nhận. Không nối output trực tiếp với writer. CV-01,03 DONE. CV-02,04–12 IN_REVIEW. CV-13,14 TODO.
