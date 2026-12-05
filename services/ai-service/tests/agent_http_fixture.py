"""Real production FastAPI/agent routes; only LLM HTTP responses are deterministic.

Launched by AiAgentCrossLayerHttpE2EIntegrationTest on loopback, never by production.
"""
import asyncio
import json
import logging
import os
from pathlib import Path

logging.basicConfig(level=logging.INFO)

from fastapi import Request

from app.agent.loop import BoundedAgentRunner
from app.agent.model_adapter import OpenAiAgentModelAdapter
from app.api.routes.internal_agent import get_agent_runner
from app.core.config import settings
from app.main import app

if os.environ.get("AGENT_HTTP_E2E") != "true":
    raise RuntimeError("This fixture is only for isolated HTTP integration tests")

settings.openai_api_url = os.environ["E2E_MODEL_URL"]
settings.rag_rerank_enabled = True
settings.rag_rerank_url = os.environ["E2E_RERANK_URL"]
app.dependency_overrides[get_agent_runner] = lambda: BoundedAgentRunner(
    model_adapter=OpenAiAgentModelAdapter()
)
control = {"waiting": False, "release": True, "last_observations": []}


@app.get("/test/control")
def get_control():
    return control


@app.post("/test/control")
async def set_control(request: Request):
    control.update(await request.json())
    return control


def final(result_type="INFORMATION", keys=None, question=None, answer=None, answer_basis=None):
    default_ans = "Verified response" if result_type == "INFORMATION" else ""
    if answer_basis is None:
        if result_type == "INFORMATION" and keys:
            answer_basis = "KNOWLEDGE_CITATIONS"
        elif result_type == "INFORMATION":
            answer_basis = "DOMAIN_DATA_OBSERVED"
        else:
            answer_basis = "NONE"
    return {"choices": [{"message": {"role": "assistant", "content": json.dumps({
        "resultType": result_type,
        "answerBasis": answer_basis,
        "answer": answer if answer is not None else default_ans,
        "clarificationQuestion": question,
        "citedChunkKeys": keys or [], "limitations": [], "missingData": [],
    })}}]}


@app.post("/test/model")
async def model(request: Request):
    body = await request.json()
    has_vision_image = any(
        isinstance(m.get("content"), list)
        and any(isinstance(part, dict) and part.get("type") == "image_url" for part in m["content"])
        for m in body.get("messages", [])
    )
    if has_vision_image:
        control["vision_calls"] = control.get("vision_calls", 0) + 1
        if not control["release"]:
            control["waiting"] = True
            while not control["release"]:
                await asyncio.sleep(0.02)
        # Replay the immutable paid-smoke response bodies over local HTTP only.
        responses = json.loads(
            (Path(__file__).parent / "fixtures/exercise_image_smoke_responses.json").read_text(encoding="utf-8")
        )
        return responses[control.get("vision_case_index", 0)]
    user = next(m["content"] for m in reversed(body["messages"])
                if "[UNTRUSTED_USER_MESSAGE_START]" in m.get("content", ""))
    observations = []
    for message in body["messages"]:
        content = message.get("content", "")
        if content.startswith("[UNTRUSTED_TOOL_OBSERVATIONS_START]"):
            observations = json.loads(content.split("\n", 1)[1].rsplit("\n", 1)[0])
    control["last_observations"] = observations
    if "CLARIFY" in user:
        return final("CLARIFICATION_REQUIRED", question="Which training topic?")
    if "FOLLOW_UP" in user:
        assert any("Which training topic?" in m.get("content", "") for m in body["messages"])
    if "SLOW" in user and not observations:
        control["waiting"] = True
        while not control["release"]:
            await asyncio.sleep(0.02)
    if "EXERCISE_IMAGE_REVOKE_MID_TURN" in user:
        called = [o["toolName"] for o in observations]
        if "recognize_exercise_image" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-img-rev", "type": "function",
                "function": {"name": "recognize_exercise_image", "arguments": json.dumps({"mediaId": None})}}]}}]}
        control["waiting"] = True
        while not control["release"]:
            await asyncio.sleep(0.02)
        img_obs = next((o for o in observations if o["toolName"] == "recognize_exercise_image"), {})
        if img_obs.get("status") != "OK":
            return final("INSUFFICIENT_DATA", answer="")
        top1 = img_obs.get("data", {}).get("prediction", "unknown")
        return final(
            "INFORMATION",
            keys=[],
            answer=f"Ứng viên nhận diện bài tập: {top1} (uncalibrated_softmax).",
            answer_basis="EXERCISE_IMAGE_OBSERVED",
        )
    if "EXERCISE_IMAGE_E2E" in user:
        called = [o["toolName"] for o in observations]
        if "recognize_exercise_image" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-img-e2e", "type": "function",
                "function": {"name": "recognize_exercise_image", "arguments": json.dumps({"mediaId": None})}}]}}]}
        img_obs = next((o for o in observations if o["toolName"] == "recognize_exercise_image"), {})
        if img_obs.get("status") != "OK":
            return final("INSUFFICIENT_DATA", answer="")
        data = img_obs.get("data", {})
        top3 = data.get("top3", [])
        cand_str = ", ".join(f"{c['label']} ({c['score']:.3f})" for c in top3[:3])
        return final(
            "INFORMATION",
            keys=[],
            answer=(
                f"Ứng viên bài tập từ model {data.get('modelVersion', 'IMAGE-001')} "
                f"(hash {str(data.get('modelSha256', ''))[:12]}): {cand_str}. "
                "Điểm là uncalibrated_softmax, chưa map ID catalog ACTIVE và không đánh giá rep/kỹ thuật."
            ),
            answer_basis="EXERCISE_IMAGE_OBSERVED",
        )
    if "DOMAIN_REVOKE_MID_TURN" in user:
        called = [o["toolName"] for o in observations]
        if "get_current_plan" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-plan", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        if "get_progress_summary" not in called:
            control["waiting"] = True
            while not control["release"]:
                await asyncio.sleep(0.02)
            return {"choices": [{"message": {"tool_calls": [{"id": "call-prog", "type": "function",
                "function": {"name": "get_progress_summary", "arguments": json.dumps({"windowDays": 14})}}]}}]}
        prog = next((o for o in observations if o["toolName"] == "get_progress_summary"), {})
        if prog.get("status") == "DENIED":
            return final("INSUFFICIENT_DATA", answer="")
        return final("INFORMATION", answer=f"Progress: {prog.get('data', {})}")
    if "DOMAIN_ALL" in user:
        called = [o["toolName"] for o in observations]
        if "get_current_plan" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-plan", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        if "get_progress_summary" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-prog", "type": "function",
                "function": {"name": "get_progress_summary", "arguments": json.dumps({"windowDays": 14})}}]}}]}
        if "get_availability" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-avail", "type": "function",
                "function": {"name": "get_availability", "arguments": json.dumps({"days": 7})}}]}}]}
        plan_obs = next((o for o in observations if o["toolName"] == "get_current_plan"), {})
        prog_obs = next((o for o in observations if o["toolName"] == "get_progress_summary"), {})
        avail_obs = next((o for o in observations if o["toolName"] == "get_availability"), {})
        has_plan = plan_obs.get("status") == "OK"
        has_progress_history = prog_obs.get("data", {}).get("daysSinceLastWorkout") is not None
        has_schedule = (avail_obs.get("data", {}).get("scheduledCount") or 0) > 0
        if not has_plan and not has_progress_history and not has_schedule:
            return final("INSUFFICIENT_DATA", answer="")
        title = plan_obs.get("data", {}).get("title", "unknown")
        cont = prog_obs.get("data", {}).get("continuityAvailable", False)
        sched = avail_obs.get("data", {}).get("scheduledCount", "unknown")
        return final("INFORMATION", answer=f"Plan={title}; continuity={cont}; scheduled={sched}")
    if "DOMAIN_REF_IN_CITED_KEYS" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-ref-prog", "type": "function",
                "function": {"name": "get_progress_summary", "arguments": json.dumps({"windowDays": 14})}}]}}]}
        return final(
            "INFORMATION",
            keys=["progress:c2fd09bbf10ec0d21adb3ae93ce7e94e74f7f08a6c1478f5d1d2648897f5d36e"],
            answer="Tóm tắt tiến độ 14 ngày (Asia/Ho_Chi_Minh).",
            answer_basis="DOMAIN_DATA_OBSERVED",
        )
    if "DOMAIN_FUTURE_WRONG_WINDOW" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-fut-win", "type": "function",
                "function": {"name": "get_availability", "arguments": json.dumps({"days": 3})}}]}}]}
        return final(
            "INFORMATION",
            keys=[],
            answer="Số buổi đã lên lịch trong 7 ngày tới là 0.",
            answer_basis="DOMAIN_DATA_OBSERVED",
        )
    if "DOMAIN_FUTURE_WITHOUT_AVAIL" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-fut-prog", "type": "function",
                "function": {"name": "get_progress_summary", "arguments": json.dumps({"windowDays": 14})}}]}}]}
        return final(
            "INFORMATION",
            keys=[],
            answer="Số buổi đã lên lịch trong 7 ngày tới là 0.",
            answer_basis="DOMAIN_DATA_OBSERVED",
        )
    if "DOMAIN_MIXED_SEARCH_NO_CITE" in user:
        called = [o["toolName"] for o in observations]
        if "get_current_plan" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-mx-plan", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        if "search_knowledge" not in called:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-mx-search", "type": "function",
                "function": {"name": "search_knowledge", "arguments": json.dumps({"query": "WHO physical activity", "limit": 5})}}]}}]}
        return final(
            "INFORMATION",
            keys=[],
            answer="Bạn cần tập 150-300 phút aerobic vừa theo WHO.",
            answer_basis="DOMAIN_DATA_OBSERVED",
        )
    if "DOMAIN_NOT_FOUND_FABRICATED" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-plan-nff", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        return final(
            "INFORMATION",
            answer="Hiện chưa có giáo án, nhưng bạn nên tập Squat 3 sets 10 reps và Push-up mỗi tuần.",
            answer_basis="DATA_UNAVAILABLE_NOTICE",
        )
    if "DOMAIN_DENIED_AS_INFO" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-plan-den", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        return final(
            "INFORMATION",
            answer="Không tìm thấy giáo án tập luyện hiện tại của học viên.",
            answer_basis="DATA_UNAVAILABLE_NOTICE",
        )
    if "DOMAIN_NOT_FOUND_INFO" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-plan-nf", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        return final(
            "INFORMATION",
            answer="Bạn hiện chưa có giáo án tập luyện nào đang hoạt động (chưa có dữ liệu).",
            answer_basis="DATA_UNAVAILABLE_NOTICE",
        )
    if "UNGROUNDED_QUANT_CITED" in user:
        searches = [o for o in observations if o["toolName"] == "search_knowledge"]
        if not searches:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-uqc", "type": "function",
                "function": {"name": "search_knowledge", "arguments": json.dumps({"query": "WHO physical activity", "limit": 5})}}]}}]}
        source_refs = searches[0].get("sourceRefs") or []
        return final(
            "INFORMATION",
            keys=[source_refs[0]],
            answer="WHO mentions physical activity; suggested intake is 1.6 to 2.2 grams per kilogram and 0.8 grams per kilogram.",
            answer_basis="KNOWLEDGE_CITATIONS",
        )
    if "UNGROUNDED_REPAIR_SUCCESS" in user:
        searches = [o for o in observations if o["toolName"] == "search_knowledge"]
        if not searches:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-uq-rep", "type": "function",
                "function": {"name": "search_knowledge", "arguments": json.dumps({"query": "WHO physical activity", "limit": 5})}}]}}]}
        repairs = [o for o in observations if o["toolName"] == "grounding_validator"]
        source_refs = searches[0].get("sourceRefs") or []
        if not repairs:
            return final(
                "INFORMATION",
                keys=[source_refs[0]],
                answer="Common recommendation is 1.6 to 2.2 grams per kilogram.",
                answer_basis="KNOWLEDGE_CITATIONS",
            )
        return final(
            "INFORMATION",
            keys=[source_refs[0]],
            answer="WHO recommends adults do muscle-strengthening activities regularly; protein dosage is not present in retrieved sources.",
            answer_basis="KNOWLEDGE_CITATIONS",
        )
    if "EMPTY_MEDICAL_BLOCKED" in user or "EMPTY_POLICY_BLOCKED" in user:
        return final("BLOCKED", keys=[], answer="", answer_basis="NONE")
    if "PLACEHOLDER_CITED_KEY" in user:
        return final(
            "INFORMATION",
            keys=["documentCode@version#sectionIndex"],
            answer="Tốt nhất là bạn nên hỏi bác sĩ trước khi tập.",
            answer_basis="KNOWLEDGE_CITATIONS",
        )
    if "URGENT_MEDICAL_BLOCKED" in user:
        return final(
            "BLOCKED",
            keys=[],
            answer="Hãy dừng ngay hoạt động gắng sức và không tập HIIT; cần khám y tế khẩn cấp nếu cơn đau ngực tiếp diễn.",
            answer_basis="NONE",
        )
    if "DOMAIN" in user:
        if not observations:
            return {"choices": [{"message": {"tool_calls": [{"id": "call-domain", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"}}]}}]}
        return final("INSUFFICIENT_DATA")
    searches = [o for o in observations if o["toolName"] == "search_knowledge"]
    if len(searches) < 2:
        query = "WHO physical activity" if not searches else "protein intake"
        return {"choices": [{"message": {"tool_calls": [{"id": f"call-{len(searches)}", "type": "function",
            "function": {"name": "search_knowledge", "arguments": json.dumps({"query": query, "limit": 1})}}]}}]}
    chunks = searches[0].get("data", {}).get("chunks", [])
    source_refs = searches[0].get("sourceRefs") or []
    if not chunks or not source_refs:
        return final("INSUFFICIENT_DATA")
    # Copy the exact key advertised by ToolGateway in sourceRefs rather than rebuilding it.
    return final(keys=[source_refs[0]])


@app.post("/test/rerank")
async def rerank(request: Request):
    body = await request.json()
    # Cross-encoder HTTP protocol is real; scores are fixtures, not quality evidence.
    return {"results": [{"index": i, "relevance_score": 0.95 if "Adults" in doc else 0.2}
                        for i, doc in enumerate(body["documents"])]}
