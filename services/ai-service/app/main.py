import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.routes.internal_agent import router as internal_agent_router
from app.api.routes.internal_inbody_extract import router as internal_inbody_extract_router
from app.api.routes.internal_intent import router as internal_intent_router
from app.api.routes.internal_interpretation import router as interpretation_router
from app.api.routes.internal_knowledge import router as internal_knowledge_router
from app.api.routes.internal_nutrition_meal_plan import (
    router as internal_nutrition_meal_plan_router,
)
from app.api.routes.internal_plan_range import router as internal_plan_range_router
from app.api.routes.internal_progress_summary import router as internal_progress_summary_router
from app.api.routes.internal_shadow import router as shadow_router
from app.api.routes.internal_workout_adjustment import router as internal_workout_adjustment_router
from app.api.routes.internal_workout_proposal import router as internal_workout_proposal_router
from app.api.routes.internal_workout_reschedule import router as internal_workout_reschedule_router
from app.core.config import settings
from app.services.exercise_image_limiter import (
    get_shared_image_limiter,
    shutdown_shared_image_limiter,
)
from app.services.exercise_image_vision import create_exercise_image_vision_recognizer_from_settings
from app.services.inbody_vision import create_inbody_vision_extractor_from_settings


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.exercise_image_recognizer = None
    app.state.exercise_image_limiter = None
    app.state.inbody_vision_extractor = None
    app.state.inbody_extract_enabled = settings.ai_inbody_extract_enabled
    if settings.ai_exercise_image_enabled:
        app.state.exercise_image_recognizer = create_exercise_image_vision_recognizer_from_settings(
            settings
        )
        app.state.exercise_image_limiter = get_shared_image_limiter()
    if settings.ai_inbody_extract_enabled:
        app.state.inbody_vision_extractor = create_inbody_vision_extractor_from_settings(settings)
        if app.state.exercise_image_limiter is None:
            app.state.exercise_image_limiter = get_shared_image_limiter()
    try:
        yield
    finally:
        app.state.exercise_image_recognizer = None
        app.state.exercise_image_limiter = None
        app.state.inbody_vision_extractor = None
        shutdown_shared_image_limiter(wait=False)


app = FastAPI(
    title="Fitness Coaching AI Service",
    version="0.1.0",
    description="Creates structured recommendations without applying business changes.",
    lifespan=lifespan,
)

app.include_router(internal_agent_router)
if os.getenv("AI_AGENT_V2_ENABLED", "").strip().lower() == "true":
    from app.api.routes.internal_agent_v2 import router as internal_agent_v2_router

    app.include_router(internal_agent_v2_router)
app.include_router(internal_inbody_extract_router)
app.include_router(internal_intent_router)
if settings.environment == "qa":
    app.include_router(shadow_router)
    app.include_router(interpretation_router)
app.include_router(internal_plan_range_router)
app.include_router(internal_nutrition_meal_plan_router)
app.include_router(internal_knowledge_router)
app.include_router(internal_workout_proposal_router)
app.include_router(internal_workout_adjustment_router)
app.include_router(internal_workout_reschedule_router)
app.include_router(internal_progress_summary_router)


@app.get("/health", tags=["operations"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "fitness-coaching-ai-service"}
