from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from app.core.dependencies import ServiceFactory, build_services, get_services, require_recruiter
from app.dtos.application_dto import (
    ApplicantContact,
    ApplicationStatusResponse,
    JobApplicationResponse,
    UpdateApplicationRequest,
)
from app.dtos.common import ApiResponse
from app.dtos.evaluation_dto import (
    CreateEvaluationRequest,
    EvaluationResponse,
    EvaluationSummary,
    RankedCandidate,
    RecommendationView,
)
from app.dtos.graph_dto import GraphResponse
from app.dtos.job_dto import CreateJobRequest, JobResponse, UpdateJobRequest, UpdateRequirementsRequest
from app.dtos.match_dto import score_breakdown, skill_names
from app.entities.user import User
from app.services.evaluation_service import EvaluationBundle

router = APIRouter(prefix="/api/recruiter", tags=["recruiter"])


# --- jobs --------------------------------------------------------------------------
@router.post("/jobs", response_model=ApiResponse[JobResponse], status_code=status.HTTP_201_CREATED,
             summary="Post a job from JD text or an uploaded JD file; requirements are extracted (calls the LLM)")
async def create_job(body: CreateJobRequest, user: User = Depends(require_recruiter),
                     services: ServiceFactory = Depends(get_services)):
    job, degraded, warnings = await services.jobs.create(user, body, visibility="public")
    return ApiResponse(data=JobResponse.from_entity(job), degraded=degraded, warnings=warnings)


@router.get("/jobs", response_model=ApiResponse[list[JobResponse]], summary="My job postings (open and closed)")
async def my_jobs(user: User = Depends(require_recruiter), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[JobResponse.from_entity(j) for j in await services.jobs.list_own(user)])


@router.get("/jobs/{job_id}", response_model=ApiResponse[JobResponse], summary="One of my jobs")
async def my_job(job_id: str, user: User = Depends(require_recruiter), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=JobResponse.from_entity(await services.jobs.get_owned(user, job_id)))


@router.patch("/jobs/{job_id}", response_model=ApiResponse[JobResponse], summary="Edit job metadata / open-close")
async def update_job(job_id: str, body: UpdateJobRequest, user: User = Depends(require_recruiter),
                     services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=JobResponse.from_entity(await services.jobs.update(user, job_id, body)))


@router.put("/jobs/{job_id}/requirements", response_model=ApiResponse[JobResponse],
            summary="Replace the requirement list (bumps job.version; scores are recomputed on next read)")
async def update_requirements(job_id: str, body: UpdateRequirementsRequest, user: User = Depends(require_recruiter),
                              services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=JobResponse.from_entity(await services.jobs.update_requirements(user, job_id, body)))


# --- evaluations ---------------------------------------------------------------------
def _evaluation_response(b: EvaluationBundle) -> EvaluationResponse:
    ev, job, profiles = b.evaluation, b.job, b.profiles
    ranking = [
        RankedCandidate(
            rank=i + 1, profile_id=m.profile_id, label=profiles[m.profile_id].label, match_id=m.id,  # type: ignore[arg-type]
            score=m.score, must_have_coverage=m.must_have_coverage, nice_to_have_coverage=m.nice_to_have_coverage,
            experience_fit=m.experience_fit, total_years_experience=profiles[m.profile_id].total_years_experience,
            breakdown=score_breakdown(m, job),
            matched_skills=skill_names(m, job, {"match"}), partial_skills=skill_names(m, job, {"partial"}),
            missing_skills=skill_names(m, job, {"missing"}),
        )
        for i, m in enumerate(b.ranking) if m.profile_id in profiles
    ]
    rec = None
    if ev.recommendation and ev.recommendation.profile_id in profiles:
        r = ev.recommendation
        runner = profiles.get(r.runner_up_id) if r.runner_up_id else None
        rec = RecommendationView(profile_id=r.profile_id, label=profiles[r.profile_id].label,
                                 runner_up_id=r.runner_up_id, runner_up_label=runner.label if runner else None,
                                 reasoning=r.reasoning, risks=r.risks, interview_questions=r.interview_questions)
    return EvaluationResponse(
        id=ev.id, job_id=ev.job_id, status=ev.status, progress=ev.progress, ranking=ranking,  # type: ignore[arg-type]
        recommendation=rec, stale=ev.status == "done" and ev.job_version != job.version, degraded=ev.degraded,
        warnings=ev.warnings, error=ev.error, created_at=ev.created_at, finished_at=ev.finished_at,
    )


@router.post("/jobs/{job_id}/evaluations", response_model=ApiResponse[EvaluationResponse],
             status_code=status.HTTP_202_ACCEPTED,
             summary="Start a multi-CV evaluation (runs in the background; poll GET /evaluations/{id})")
async def start_evaluation(job_id: str, body: CreateEvaluationRequest, request: Request,
                           background_tasks: BackgroundTasks, user: User = Depends(require_recruiter),
                           services: ServiceFactory = Depends(get_services)):
    evaluation, file_ids, profile_ids = await services.evaluations.start(
        user, job_id, body.file_ids, body.profile_ids, body.include_applicants)
    runner = build_services(request.app.state).evaluations  # own factory: outlives this request
    background_tasks.add_task(runner.run, evaluation.id, user, file_ids, profile_ids)
    bundle = await services.evaluations.get(user, evaluation.id)  # type: ignore[arg-type]
    return ApiResponse(data=_evaluation_response(bundle))


@router.get("/jobs/{job_id}/evaluations", response_model=ApiResponse[list[EvaluationSummary]],
            summary="Evaluation runs for a job (newest first)")
async def list_evaluations(job_id: str, user: User = Depends(require_recruiter),
                           services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[
        EvaluationSummary(id=e.id, status=e.status, progress=e.progress, candidate_count=len(e.profile_ids),  # type: ignore[arg-type]
                          created_at=e.created_at, finished_at=e.finished_at)
        for e in await services.evaluations.list_for_job(user, job_id)
    ])


@router.get("/evaluations/{evaluation_id}", response_model=ApiResponse[EvaluationResponse],
            summary="Evaluation status / progress / ranking / recommendation (poll every ~2 s while running)")
async def get_evaluation(evaluation_id: str, user: User = Depends(require_recruiter),
                         services: ServiceFactory = Depends(get_services)):
    bundle = await services.evaluations.get(user, evaluation_id)
    return ApiResponse(data=_evaluation_response(bundle), degraded=bundle.evaluation.degraded,
                       warnings=bundle.evaluation.warnings)


# --- knowledge graph ---------------------------------------------------------------
@router.get("/jobs/{job_id}/graph", response_model=ApiResponse[GraphResponse],
            summary="Skill Knowledge Graph for a job and its candidates")
async def job_graph(
    job_id: str,
    evaluation_id: str | None = Query(default=None, description="Default: latest finished evaluation, else applicants"),
    scope: Literal["relevant", "all"] = Query(default="relevant",
                                              description="relevant = only candidate skills related to the job"),
    user: User = Depends(require_recruiter),
    services: ServiceFactory = Depends(get_services),
):
    return ApiResponse(data=await services.graph.build(user, job_id, evaluation_id, scope))


# --- applications --------------------------------------------------------------------
@router.get("/jobs/{job_id}/applications", response_model=ApiResponse[list[JobApplicationResponse]],
            summary="Applicants for my job, best score first")
async def job_applications(job_id: str, user: User = Depends(require_recruiter),
                           services: ServiceFactory = Depends(get_services)):
    result = []
    for v in await services.applications.list_for_job(user, job_id):
        result.append(JobApplicationResponse(
            id=v.application.id, profile_id=v.application.profile_id,  # type: ignore[arg-type]
            label=v.profile.label if v.profile else "Deleted profile",
            applicant=ApplicantContact(full_name=v.applicant.full_name if v.applicant else "Unknown",
                                       email=v.applicant.email if v.applicant else ""),
            status=v.application.status, score=v.match.score if v.match else None,
            must_have_coverage=v.match.must_have_coverage if v.match else None,
            created_at=v.application.created_at,
        ))
    return ApiResponse(data=result)


@router.patch("/applications/{application_id}", response_model=ApiResponse[ApplicationStatusResponse],
              summary="Shortlist / reject an application")
async def update_application(application_id: str, body: UpdateApplicationRequest,
                             user: User = Depends(require_recruiter), services: ServiceFactory = Depends(get_services)):
    application = await services.applications.update_status(user, application_id, body.status)
    return ApiResponse(data=ApplicationStatusResponse(id=application.id, status=application.status))  # type: ignore[arg-type]
