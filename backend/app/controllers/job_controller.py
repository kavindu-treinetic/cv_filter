from fastapi import APIRouter, Depends, Query, status

from app.core.dependencies import ServiceFactory, get_current_user, get_services, require_applicant
from app.dtos.application_dto import ApplicationResponse, ApplyRequest
from app.dtos.common import ApiResponse, Page
from app.dtos.job_dto import JobBrief, JobResponse
from app.entities.user import User

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


@router.get("", response_model=ApiResponse[Page[JobResponse]], summary="Browse open public jobs")
async def list_jobs(
    q: str | None = Query(default=None, max_length=100, description="Search title, company or skill"),
    page: int = Query(default=1, ge=1),
    size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_user),
    services: ServiceFactory = Depends(get_services),
):
    items, total = await services.jobs.list_public(q, page, size)
    return ApiResponse(data=Page(items=[JobResponse.from_entity(j) for j in items], total=total, page=page, size=size))


@router.get("/{job_id}", response_model=ApiResponse[JobResponse], summary="Job detail (public, or your own private JD)")
async def get_job(job_id: str, user: User = Depends(get_current_user), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=JobResponse.from_entity(await services.jobs.get_visible(user, job_id)))


@router.post("/{job_id}/apply", response_model=ApiResponse[ApplicationResponse], status_code=status.HTTP_201_CREATED,
             summary="Apply to an open job with one of your CV profiles (applicant)")
async def apply(job_id: str, body: ApplyRequest, user: User = Depends(require_applicant),
                services: ServiceFactory = Depends(get_services)):
    application, job = await services.applications.apply(user, job_id, body.profile_id)
    return ApiResponse(data=ApplicationResponse(id=application.id, job=JobBrief.from_entity(job),  # type: ignore[arg-type]
                                                profile_id=application.profile_id, status=application.status,
                                                created_at=application.created_at))
