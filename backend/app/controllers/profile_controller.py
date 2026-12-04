from fastapi import APIRouter, Depends, status

from app.core.dependencies import ServiceFactory, get_current_user, get_services
from app.dtos.common import ApiResponse
from app.dtos.profile_dto import CreateProfileRequest, ProfileResponse, ProfileSummaryResponse
from app.entities.user import User

router = APIRouter(prefix="/api/profiles", tags=["profiles"])


@router.post("", response_model=ApiResponse[ProfileResponse], status_code=status.HTTP_201_CREATED,
             summary="Extract a grounded skill profile from an uploaded CV (slow: calls the LLM; cached per file)")
async def create_profile(body: CreateProfileRequest, user: User = Depends(get_current_user),
                         services: ServiceFactory = Depends(get_services)):
    profile, warnings = await services.profiles.create_from_file(user, body.file_id)
    return ApiResponse(data=ProfileResponse.from_entity(profile), degraded=profile.status == "degraded",
                       warnings=warnings)


@router.get("", response_model=ApiResponse[list[ProfileSummaryResponse]], summary="My CV profiles")
async def list_profiles(user: User = Depends(get_current_user), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[ProfileSummaryResponse.from_entity(p, name) for p, name in await services.profiles.list_own(user)])


@router.get("/{profile_id}", response_model=ApiResponse[ProfileResponse],
            summary="Profile detail (owner, or a recruiter whose job this applicant applied to)")
async def get_profile(profile_id: str, user: User = Depends(get_current_user),
                      services: ServiceFactory = Depends(get_services)):
    profile = await services.profiles.get_accessible(user, profile_id)
    return ApiResponse(data=ProfileResponse.from_entity(profile), degraded=profile.status == "degraded")
