import asyncio
import copy
import json
from uuid import UUID

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import settings
from app.integrations.openai_f02_provider import OpenAIF02WorkoutProvider
from app.main import app
from app.schemas.f02_schemas import F02WorkoutProposalRequest

VARIATION = "a0000000-0000-4000-8000-000000000001"


def request_context(**overrides):
    return F02WorkoutProposalRequest.model_validate({
        "studentId": "11111111-1111-4111-8111-111111111111",
        "mode": "SELF_DIRECTED", "fitnessLevel": "BEGINNER", "goalType": "GENERAL_FITNESS",
        "equipmentAvailable": ["BODYWEIGHT"], "continuityState": "CONFIRMED_NEW",
        "preferences": {"preferredDaysPerWeek": 1, "preferredSessionMinutes": 45},
        "candidateVariationIds": [VARIATION],
        "candidateVariations": [{
            "variationId": VARIATION, "exerciseName": "Squat", "variationName": "Bodyweight squat",
            "difficulty": "BEGINNER", "requiredEquipment": ["BODYWEIGHT"],
            "muscleGroups": ["QUADS"], "movementPattern": "SQUAT",
        }], **overrides,
    })


def proposal_payload():
    return {
        "recommendationType": "WORKOUT_PLAN_PROPOSAL", "summary": "Lịch tập làm quen",
        "reasoning": ["Phù hợp mục tiêu và thiết bị"], "usedData": ["BEGINNER"],
        "missingData": ["Chưa đo sức mạnh"], "limitations": ["Tập nhẹ khi quay lại"],
        "confidence": 0.8,
        "plan": {"name": "Tuần khởi động", "durationWeeks": 1, "sessions": [{
            "weekNumber": 1, "dayNumber": 1, "sequenceNumber": 1, "name": "Buổi 1",
            "estimatedDurationMinutes": 45, "supervision": "SELF_PERFORMABLE",
            "prescriptions": [{"exerciseVariationId": VARIATION, "sequenceNumber": 1,
                               "targetSets": 2, "targetRepsMin": 8, "targetRepsMax": 12,
                               "targetLoad": None, "restSeconds": 60}],
        }]},
    }


def call_provider(monkeypatch, payload=None, context=None, status=200, finish="stop", refusal=None):
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("test-key"))
    monkeypatch.setattr(settings, "openai_max_retries", 0)
    captured = []

    def handle(request):
        captured.append(json.loads(request.content))
        return httpx.Response(status, json={
            "choices": [{"finish_reason": finish, "message": {
                "content": json.dumps(payload if payload is not None else proposal_payload()),
                "refusal": refusal,
            }}], "usage": {"prompt_tokens": 100, "completion_tokens": 200},
        })

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
            return await OpenAIF02WorkoutProvider(client).generate_proposal(context or request_context())

    return asyncio.run(run()), captured


def test_openai_generation_is_grounded_private_and_has_measured_metadata(monkeypatch):
    proposal, calls = call_provider(monkeypatch)
    assert proposal.plan.sessions[0].prescriptions[0].exerciseVariationId == UUID(VARIATION)
    assert proposal.generationMetadata.provider == "openai"
    assert proposal.generationMetadata.inputTokens == 100
    assert proposal.generationMetadata.outputTokens == 200
    assert calls[0]["store"] is False
    schema = calls[0]["response_format"]["json_schema"]
    assert schema["strict"] is True
    assert set(schema["schema"]["required"]) == set(schema["schema"]["properties"])
    prompt = json.loads(calls[0]["messages"][1]["content"])
    assert "studentId" not in prompt
    assert "goalId" not in prompt
    assert prompt["candidateVariations"][0]["variationName"] == "Bodyweight squat"


@pytest.mark.parametrize("mutation", [
    "unknown_id", "wrong_days", "wrong_reps", "absolute_load", "exceeds_time",
    "duplicate_exercise", "supervision", "extra_field", "metadata_spoof",
])
def test_invalid_outputs_never_create_proposals(monkeypatch, mutation):
    payload = proposal_payload()
    session = payload["plan"]["sessions"][0]
    exercise = session["prescriptions"][0]
    if mutation == "unknown_id":
        exercise["exerciseVariationId"] = "b0000000-0000-4000-8000-000000000001"
    elif mutation == "wrong_days":
        payload["plan"]["sessions"].append(copy.deepcopy(session))
    elif mutation == "wrong_reps":
        exercise["targetRepsMax"] = 2
    elif mutation == "absolute_load":
        exercise["targetLoad"] = 100
    elif mutation == "exceeds_time":
        session["estimatedDurationMinutes"] = 90
    elif mutation == "duplicate_exercise":
        session["prescriptions"].append(copy.deepcopy(exercise))
    elif mutation == "supervision":
        session["supervision"] = "COACH_REQUIRED"
    elif mutation == "extra_field":
        payload["applyAutomatically"] = True
    else:
        payload["generationMetadata"] = {"provider": "openai", "model": "fake"}
    with pytest.raises(HTTPException) as exc:
        call_provider(monkeypatch, payload=payload)
    assert exc.value.status_code == 502


@pytest.mark.parametrize("status,finish,refusal", [(429, "stop", None), (401, "stop", None),
                                                  (200, "length", None), (200, "stop", "refused")])
def test_provider_errors_and_refusals_never_fall_back(monkeypatch, status, finish, refusal):
    with pytest.raises(HTTPException) as exc:
        call_provider(monkeypatch, status=status, finish=finish, refusal=refusal)
    assert exc.value.status_code == 502


def test_prolonged_inactivity_volume_is_checked(monkeypatch):
    payload = proposal_payload()
    payload["plan"]["sessions"][0]["prescriptions"][0]["targetSets"] = 4
    with pytest.raises(HTTPException):
        call_provider(monkeypatch, payload=payload,
                      context=request_context(continuityState="PROLONGED_INACTIVITY"))


def test_incompatible_catalog_is_blocked_before_network(monkeypatch):
    with pytest.raises(HTTPException) as exc:
        call_provider(monkeypatch, context=request_context(equipmentAvailable=["DUMBBELL"]))
    assert exc.value.status_code == 422


def test_route_selects_openai_and_missing_key_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "f02_provider", "openai")
    response = TestClient(app).post("/internal/v1/workout-proposals/generate",
        headers={"X-Internal-Service-Key": settings.internal_service_key},
        json=request_context().model_dump(mode="json"))
    assert response.status_code == 503


def test_unknown_provider_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "f02_provider", "invalid")
    response = TestClient(app).post("/internal/v1/workout-proposals/generate",
        headers={"X-Internal-Service-Key": settings.internal_service_key},
        json=request_context().model_dump(mode="json"))
    assert response.status_code == 500


def test_timeout_is_reported_without_fallback(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("test-key"))

    def timeout(request):
        raise httpx.ReadTimeout("synthetic timeout", request=request)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
            return await OpenAIF02WorkoutProvider(client).generate_proposal(request_context())

    with pytest.raises(HTTPException) as exc:
        asyncio.run(run())
    assert exc.value.status_code == 504


def test_transient_provider_error_retries_once(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("test-key"))
    monkeypatch.setattr(settings, "openai_max_retries", 1)
    attempts = []

    def handle(request):
        attempts.append(request)
        if len(attempts) == 1:
            return httpx.Response(503)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": json.dumps(proposal_payload()),
        }}]})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
            return await OpenAIF02WorkoutProvider(client).generate_proposal(request_context())

    result = asyncio.run(run())
    assert len(attempts) == 2
    assert result.generationMetadata.inputTokens is None
