from fastapi import APIRouter, Depends

from app.core.config import settings
from app.core.security import verify_internal_service_key
from app.schemas.plan_range_generate import PlanRangeGenerateRequest, PlanRangeGenerateResponse
from app.services.plan_range_generator import create_plan_range_generator_from_settings

router = APIRouter(
    prefix="/internal/v1/workflows/plan-range",
    tags=["internal-workflows"],
    dependencies=[Depends(verify_internal_service_key)],
)


@router.post("/generate", response_model=PlanRangeGenerateResponse)
def generate_plan_range(request: PlanRangeGenerateRequest) -> PlanRangeGenerateResponse:
    generator = create_plan_range_generator_from_settings(settings)
    return generator.generate(request)
