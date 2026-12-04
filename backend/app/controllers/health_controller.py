from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.core.dependencies import ServiceFactory, get_services
from app.dtos.common import ApiResponse
from app.dtos.health_dto import HealthResponse

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=ApiResponse[HealthResponse], summary="API, MongoDB and LLM status (public)")
async def health(services: ServiceFactory = Depends(get_services)):
    result = await services.health.check()
    body = ApiResponse(data=result, degraded=result.llm != "ok").model_dump(mode="json")
    return JSONResponse(body, status_code=200 if result.mongo == "ok" else 503)
