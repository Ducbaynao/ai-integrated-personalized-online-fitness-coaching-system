# Artifact QA

services/backend/target/chat-qa-f97fe42da96a.jar

SHA256 f97fe42da96af75541ceb922facb52cb82997bec90b58d9f3d32f9169023e54d

Build Maven offline qua python services/backend/qa/build_id.py. Kiểm tra manifest entrypoint và mở ZIP xác minh ContextInterpreter, QaPreview, QaEvidence, QaMerge, QaDialogue. check_id.py chạy kiểm tra trên bytecode JAR không dùng --source. Spring chạy loopback trên candidate mới. Bản cũ eacbfc93b1b4 giữ nguyên.

Ledger SHA256 đã đối chiếu

- a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd
- 424d4872d4970dfde6f7aa448307a2668b6f877f349ec8e5e674c6b44376d3ce
- 59da75f9a9cefee9d7ab00ea6e2ab960843dbbda8a2c7a61def9ab37d41ec9f7

Chỉ đọc byte hash hai ledger đầu. Recovery 2 dùng SQLite mode=ro immutable=1 để lấy Result2.
