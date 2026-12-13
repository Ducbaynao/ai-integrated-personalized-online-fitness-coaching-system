# Inventory · 13/12/2026

Source e3508a5 với thay đổi M4.2B. [Danh sách tham chiếu](model-references.tsv) gồm 267 file source, test, contract và docs, loại .env, file build, file trên 3 MB và binary. Đã kiểm riêng cờ provider trên đĩa trong M4.2A. Không xác nhận model đang phục vụ bằng telemetry. Runtime kiểm thử dùng simulated và HTTPX MockTransport. Không đọc giá trị khóa.

|Tác vụ|Cấu hình AI Service tại app/core/config.py|Adapter|Mặc định|
|---|---|---|---|
|READ|OPENAI_MODEL, SEMANTIC_CLASSIFIER_PROVIDER|api/routes/internal_intent.py|4o mini, disabled|
|Shadow|QA_SHADOW_MODEL, QA_SHADOW_ENABLED|api/routes/internal_shadow.py|4o mini, false|
|Sinh lịch|PLAN_RANGE_MODEL, PLAN_RANGE_PROVIDER|services/plan_range_generator.py|4o mini, auto F02|
|Thực đơn|NUTRITION_MEAL_PLAN_MODEL, NUTRITION_MEAL_PLAN_PROVIDER|services/nutrition_meal_plan_proposer.py|4o mini, auto F02|
|Thông tin|OPENAI_MODEL, F01_PROVIDER|integrations/openai_provider.py|4o mini, simulated|
|Đề xuất F02 và agent|OPENAI_MODEL, F02_PROVIDER|integrations/openai_f02_provider.py, agent/model_adapter.py|4o mini, không cho ra ngoài trong QA|
|Ảnh bài tập|EXERCISE_IMAGE_VISION_MODEL|services/exercise_image_vision.py và Spring ExerciseRecognitionContextService|4.1 mini, auto F01|
|InBody|INBODY_VISION_MODEL|services/inbody_vision.py|4.1 mini, auto F01|
|Embedding|Backend application.yml, AI_EMBEDDING_PROVIDER, AI_EMBEDDING_MODEL|OpenAiEmbeddingAdapter, EmbeddingProperties và registry V42|text-embedding-3-small, 1536, simulated|
|Rerank|RAG_RERANK_MODEL|rag/reranker.py|rerank-multilingual-v3.0 tắt, giá và vòng đời UNKNOWN|

Các model Chat dùng HTTPX POST /v1/chat/completions, max_completion_tokens, schema riêng. Endpoint embedding /v1/embeddings, [giá 0,02 USD/triệu input](https://developers.openai.com/api/docs/models/text-embedding-3-small), không dùng image/chat schema, chưa xác định ngày ngừng. Không đổi embedding space hay tự reindex. Không đổi CI hoặc Docker. F01, F02 và PLAN_RANGE_PROVIDER từng được đặt openai trong file cấu hình local, không chứng minh có request thật. Xem [thông số](model-comparison.md).
