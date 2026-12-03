"""Local synthetic infrastructure setup and HTTP checks; no OpenAI requests."""
import argparse
import hashlib
import hmac
import json
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/evaluation/exercise-image/product-llm-smoke-20261203"
PRIVATE = Path("D:/Projects/product-llm-smoke-20261203")


def start_backend():
    env = {**os.environ, "SPRING_PROFILES_ACTIVE": "dev", "SPRING_JPA_SHOW_SQL": "false",
           "NO_PROXY": "127.0.0.1,localhost,10.0.2.2", "DATABASE_URL": "jdbc:postgresql://127.0.0.1:15440/llm_smoke",
           "DATABASE_USERNAME": "fitness_app", "DATABASE_PASSWORD": "smoke-local-only-20261203",
           "JWT_SECRET": "smoke-isolated-jwt-secret-20261203-at-least-32bytes", "BACKEND_PORT": "18180",
           "AI_SERVICE_MODE": "http", "AI_SERVICE_BASE_URL": "http://127.0.0.1:18100",
           "AI_INTERNAL_SERVICE_KEY": "smoke-isolated-internal-key-20261203", "AI_AGENT_PROPOSALS_ENABLED": "false",
           "AI_EXERCISE_IMAGE_ENABLED": "true", "AI_EMBEDDING_PROVIDER": "simulated", "AI_KNOWLEDGE_OUTBOX_WORKER_ENABLED": "false",
           "APP_SCHEDULING_ENABLED": "false", "CHAT_S3_ENDPOINT": "http://127.0.0.1:19000", "CHAT_S3_PRIVATE_BUCKET": "llm-smoke-images",
           "CHAT_S3_ACCESS_KEY": "smoke-local", "CHAT_S3_SECRET_KEY": "smoke-local-only-20261203",
           "CHAT_CLAMD_INTERNAL_HOST": "127.0.0.1", "CHAT_CLAMD_INTERNAL_PORT": "3310", "AI_READ_TIMEOUT_MS": "55000",
           "MANAGEMENT_HEALTH_MAIL_ENABLED": "false"}
    with (OUT / "backend-clean.log").open("w") as stdout, (OUT / "backend-clean.err.log").open("w") as stderr:
        process = subprocess.Popen(["C:/Program Files/Eclipse Adoptium/jdk-21.0.12.101-hotspot/bin/java.exe", "-jar", str(ROOT / "services/backend/target/backend-0.0.1-SNAPSHOT.jar")],
                                   cwd=ROOT / "services/backend", env=env, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    (OUT / "backend-process.json").write_text(json.dumps({"pid": process.pid}), encoding="utf-8")
    print("Isolated backend PID", process.pid)


def create_bucket():
    now = datetime.now(UTC)
    date, timestamp = now.strftime("%Y%m%d"), now.strftime("%Y%m%dT%H%M%SZ")
    digest = hashlib.sha256(b"").hexdigest()
    host, path = "127.0.0.1:19000", "/llm-smoke-images"
    headers = f"host:{host}\nx-amz-content-sha256:{digest}\nx-amz-date:{timestamp}\n"
    signed = "host;x-amz-content-sha256;x-amz-date"
    canonical = f"PUT\n{path}\n\n{headers}\n{signed}\n{digest}"
    scope = f"{date}/us-east-1/s3/aws4_request"
    to_sign = f"AWS4-HMAC-SHA256\n{timestamp}\n{scope}\n{hashlib.sha256(canonical.encode()).hexdigest()}"
    key = ("AWS4" + "smoke-local-only-20261203").encode()
    for item in (date, "us-east-1", "s3", "aws4_request"):
        key = hmac.new(key, item.encode(), hashlib.sha256).digest()
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    response = httpx.put(f"http://{host}{path}", headers={"x-amz-date": timestamp, "x-amz-content-sha256": digest,
        "Authorization": f"AWS4-HMAC-SHA256 Credential=smoke-local/{scope}, SignedHeaders={signed}, Signature={signature}"}, trust_env=False)
    assert response.status_code in (200, 409), response.text
    return response.status_code


def main():
    bucket_status = create_bucket()
    tokens = {}
    with httpx.Client(base_url="http://127.0.0.1:18180/api/v1", trust_env=False, timeout=30) as client:
        for index in (1, 2):
            response = client.post("/auth/sessions", json={"email": f"smoke-student-{index}@synthetic.fit.local", "password": "SmokeLocal2026!"})
            assert response.status_code == 200, f"Synthetic login failed HTTP {response.status_code}: {response.text}"
            tokens[str(index)] = response.json()
        auth = {"Authorization": "Bearer " + tokens["1"]["accessToken"]}
        image = PRIVATE / "inputs/supported.jpg"
        response = client.post("/ai/media/exercise-images", headers=auth, files={"file": ("guard-check.jpg", image.read_bytes(), "image/jpeg")})
        assert response.status_code == 201, f"Upload failed {response.status_code}: {response.text}"
        uploaded = response.json()
        response = client.post("/ai/conversations", headers=auth, json={"actorRole": "STUDENT", "title": "Smoke ownership check"})
        assert response.status_code == 200, response.text
        conversation = response.json()
        # Wrong actor cannot use another student's conversation or bind that student's media.
        denied = client.post(f"/ai/conversations/{conversation['conversationId']}/turns",
                 headers={"Authorization": "Bearer " + tokens["2"]["accessToken"]},
                 json={"message": "Ownership negative smoke", "operationKey": "smoke-denied-1", "mediaId": uploaded["mediaId"]})
        assert denied.status_code in (403, 404), denied.text
        no_auth = client.post("/ai/media/exercise-images", files={"file": ("unauth.jpg", image.read_bytes(), "image/jpeg")})
        assert no_auth.status_code in (401, 403), no_auth.text
    PRIVATE.mkdir(exist_ok=True)
    (PRIVATE / "synthetic-session-tokens.json").write_text(json.dumps(tokens), encoding="utf-8")
    result = {"bucketCreateHttp": bucket_status, "authenticatedUploadHttp": 201, "uploaded": uploaded,
              "crossActorConversationHttp": denied.status_code, "unauthenticatedUploadHttp": no_auth.status_code,
              "openAiRequestsAfterNegativeChecks": json.loads((OUT / "budget-state.json").read_bytes())["requests"]}
    assert result["openAiRequestsAfterNegativeChecks"] == 0
    (OUT / "auth-upload-checks.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("setup-checks", "start-backend"), default="setup-checks", nargs="?")
    if parser.parse_args().mode == "start-backend":
        start_backend()
    else:
        main()
