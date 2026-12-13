# Artifact độc lập · 13/12/2026

|Artifact|SHA256|
|---|---|
|I-A giữ nguyên|cbaaca2a56d095a691312e5d298fbf68effba00fdc4f95f32da2780c91a4f6f5|
|I-B giữ nguyên|12567178ef6d86d2c39e87086b2eb9c783fb29324c54e6982625fedaf33822b2|
|[Manifest I-B](../agent-conversation-m4.2ib-20261213/evaluation-manifest.json)|e3d82132c27661d629192bf699c9aa3e422335512b7006c7ce96eb61e564a273|
|[JAR I-C](../../services/backend/target/chat-qa-16253e1a3837.jar)|16253e1a38377854e18e646e32fcb48580192f5c745763e3d52e84a053de2d4d|
|[Manifest I-C](execution-manifest.json)|7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2|
|[Runner](../../services/ai-service/app/qa/runner_ic.py)|6c57e7f90c9c9dfe9efadd81bb0ba81cf8e31bcefe399cb26671a1043c0668ac|
|[Bằng chứng offline](offline.json)|0fe583eda33bf039a14d5f30a361c7ba3f84c82389ef28439dbfd1511bb4cd87|

build_ic.py dùng thư mục Maven riêng. verify.py kiểm 17 điều kiện trên class lấy từ JAR. Candidate chạy qua runtime_ic.py, không dùng launcher I-B. Giữ JAR trong target để có thể kiểm SHA và chạy lại. Không tự thay bằng bản build khác.
