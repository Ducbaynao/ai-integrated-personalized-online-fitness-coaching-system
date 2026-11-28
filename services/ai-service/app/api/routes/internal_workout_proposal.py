from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.core.config import settings
from app.core.security import verify_internal_service_key
from app.integrations.openai_f02_provider import OpenAIF02WorkoutProvider
from app.integrations.simulated_f02_provider import SimulatedF02WorkoutProvider
from app.schemas.f02_schemas import F02WorkoutProposalRequest, F02WorkoutProposalResponse

router = APIRouter(
    prefix="/internal/v1/workout-proposals",
    tags=["internal-workout-proposals"],
    dependencies=[Depends(verify_internal_service_key)],
)


def get_f02_provider() -> SimulatedF02WorkoutProvider | OpenAIF02WorkoutProvider:
    if settings.f02_provider.strip().lower() == "openai":
        return OpenAIF02WorkoutProvider()
    if settings.f02_provider.strip().lower() == "simulated":
        return SimulatedF02WorkoutProvider()
    raise HTTPException(status_code=500, detail="Unsupported F02 provider configuration.")


@router.post("/generate", response_model=F02WorkoutProposalResponse, response_model_exclude_none=True)
async def generate_workout_proposal(
    request: F02WorkoutProposalRequest,
    provider: Annotated[
        SimulatedF02WorkoutProvider | OpenAIF02WorkoutProvider, Depends(get_f02_provider)
    ],
) -> F02WorkoutProposalResponse:
    """Internal endpoint invoked by Spring Boot to generate a 1-week structured workout proposal."""
    return await provider.generate_proposal(request)
