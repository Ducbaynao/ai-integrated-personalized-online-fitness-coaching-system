# Kiểm thử offline

- python -m pytest -q -p no:cacheprovider tại thư mục này đạt 43. Ruff đạt. Bao gồm 7/8, alias, ngày, đơn vị, topic, site, evidence, phủ định, đính chính, partial, dữ liệu nhạy cảm, dừng và E2.1.
- Recovery test_recovery.py, V4 test_v4.py, live V4 test_live.py chạy chung đạt 151. Dùng transport giả và thư mục tạm, kiểm tra quota, persistence, stop, restart, digest và controlled. Các test cũ kiểm hạ tầng, không chứng minh có live adapter 4.1.
- AI_TEST_MODE=true, F01/F02 simulated. AI Service 377 đạt, 1 skip, 2 cảnh báo deprecation, gồm validator v2/v3. Ruff đạt. OpenAPI hợp lệ, 14 schema và 52 fixture, 22 contract tests đạt. Không sửa Backend nên không build. git diff --check đạt.
- Không chạy live, không count, không sử dụng key. Manifest và ledger V4 giữ nguyên. Các hash đối chiếu ở handoff.
