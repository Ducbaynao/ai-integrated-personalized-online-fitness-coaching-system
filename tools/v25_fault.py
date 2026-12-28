"""Opt-in, local QA wrapper only. Discard a provider response AFTER a live call."""
import os
from collections import Counter
from threading import Lock

if os.getenv("BACKEND_BASE_URL") != "http://127.0.0.1:18327":
    raise RuntimeError("Requires isolated fault25 backend")

from app.main import app
from app.services.nutrition_meal_plan_proposer import OpenAiMealPlanProposer
from app.services.plan_range_generator import OpenAiPlanRangeGenerator

calls = Counter()
lock = Lock()

def wrap(fn, task):
    def run(self, request, *args, **kw):
        start = str(request.requestedPeriod.startDate)
        result = fn(self, request, *args, **kw)
        with lock:
            calls[task,start] += 1
            n = calls[task,start]
        reason = None
        if task=="MEALS" and start=="2029-04-06" and n==1:
            reason="WF_PROVIDER_INVALID_OUTPUT"
        if task=="MEALS" and start=="2029-05-06" and n==1:
            reason="WF_PROVIDER_TIMEOUT"
        if task=="MEALS" and start=="2029-06-06" and n<=2:
            reason="WF_PROVIDER_INVALID_OUTPUT"
        if task=="WORKOUT" and start=="2029-07-06" and n==1:
            reason="WF_PROVIDER_TIMEOUT"
        print("QA25",task,start,n,result.status,result.usage.modelCalls,reason,flush=True)
        if not reason:
            return result
        return result.model_copy(update=dict(status="PROVIDER_ERROR",days=[],summary="QA injected failure",
            errorCode=reason,errorMessage="QA injected failure"))
    return run

OpenAiMealPlanProposer.propose = wrap(OpenAiMealPlanProposer.propose,"MEALS")
OpenAiPlanRangeGenerator.generate = wrap(OpenAiPlanRangeGenerator.generate,"WORKOUT")
