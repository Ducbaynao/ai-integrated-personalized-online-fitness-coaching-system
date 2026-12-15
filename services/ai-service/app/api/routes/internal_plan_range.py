from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException

from app.core.config import settings
from app.core.qa_pilot import current
from app.core.security import verify_internal_service_key
from app.qa.internal_pilot import InternalPilot
from app.schemas.plan_range_generate import PlanRangeGenerateRequest, PlanRangeGenerateResponse
from app.services.plan_range_generator import create_plan_range_generator_from_settings

router = APIRouter(
    prefix="/internal/v1/workflows/plan-range",
    tags=["internal-workflows"],
    dependencies=[Depends(verify_internal_service_key)],
)


@router.post("/generate", response_model=PlanRangeGenerateResponse)
def generate_plan_range(
    request: PlanRangeGenerateRequest,
    x_internal_pilot_student: Annotated[str | None, Header()] = None,
) -> PlanRangeGenerateResponse:
    pilot = current.get()
    if isinstance(pilot, InternalPilot):
        if x_internal_pilot_student != str(pilot.student):
            raise HTTPException(status_code=403, detail="Pilot scope denied")
    elif x_internal_pilot_student is not None:
        raise HTTPException(status_code=403, detail="Pilot session unavailable")
    generator = create_plan_range_generator_from_settings(settings)
    return generator.generate(request)
