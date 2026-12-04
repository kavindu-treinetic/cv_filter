from fastapi import APIRouter, Depends, status

from app.core.dependencies import ServiceFactory, get_services, require_applicant
from app.dtos.application_dto import ApplicationResponse
from app.dtos.common import ApiResponse
from app.dtos.gap_dto import CreateGapAnalysisRequest, GapAnalysisResponse, GapAnalysisSummary
from app.dtos.job_dto import JobBrief
from app.dtos.match_dto import score_breakdown, skill_names
from app.dtos.recommendation_dto import RecommendationRequest, RecommendationResponse, RecommendedJob
from app.dtos.roadmap_dto import CreateRoadmapRequest, RoadmapResponse, RoadmapSummary
from app.entities.user import User

router = APIRouter(prefix="/api/applicant", tags=["applicant"])


# --- gap analysis -----------------------------------------------------------------
@router.post("/gap-analyses", response_model=ApiResponse[GapAnalysisResponse], status_code=status.HTTP_201_CREATED,
             summary="'What You Have' vs 'What You Haven't' for a CV profile against a job / pasted JD / JD file")
async def create_gap_analysis(body: CreateGapAnalysisRequest, user: User = Depends(require_applicant),
                              services: ServiceFactory = Depends(get_services)):
    bundle, warnings = await services.gap_analyses.create(user, body)
    return ApiResponse(data=GapAnalysisResponse.from_bundle(bundle), degraded=bundle.gap.degraded, warnings=warnings)


@router.get("/gap-analyses", response_model=ApiResponse[list[GapAnalysisSummary]], summary="My gap analyses")
async def list_gap_analyses(user: User = Depends(require_applicant), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[
        GapAnalysisSummary(id=b.gap.id, job=JobBrief.from_entity(b.job), score=b.match.score,  # type: ignore[arg-type]
                           degraded=b.gap.degraded, created_at=b.gap.created_at)
        for b in await services.gap_analyses.list_own(user)
    ])


@router.get("/gap-analyses/{gap_id}", response_model=ApiResponse[GapAnalysisResponse], summary="Gap analysis detail")
async def get_gap_analysis(gap_id: str, user: User = Depends(require_applicant),
                           services: ServiceFactory = Depends(get_services)):
    bundle = await services.gap_analyses.get(user, gap_id)
    return ApiResponse(data=GapAnalysisResponse.from_bundle(bundle), degraded=bundle.gap.degraded)


# --- roadmaps ------------------------------------------------------------------------
@router.post("/roadmaps", response_model=ApiResponse[RoadmapResponse], status_code=status.HTTP_201_CREATED,
             summary="Generate a time-bound upskilling roadmap from a gap analysis")
async def create_roadmap(body: CreateRoadmapRequest, user: User = Depends(require_applicant),
                         services: ServiceFactory = Depends(get_services)):
    bundle, warnings = await services.roadmaps.create(user, body)
    return ApiResponse(data=RoadmapResponse.from_bundle(bundle), degraded=bundle.roadmap.degraded, warnings=warnings)


@router.get("/roadmaps", response_model=ApiResponse[list[RoadmapSummary]], summary="My roadmaps")
async def list_roadmaps(user: User = Depends(require_applicant), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[
        RoadmapSummary(id=r.id, gap_analysis_id=r.gap_analysis_id, timeframe_weeks=r.timeframe_weeks,  # type: ignore[arg-type]
                       hours_per_week=r.hours_per_week, degraded=r.degraded, created_at=r.created_at)
        for r in await services.roadmaps.list_own(user)
    ])


@router.get("/roadmaps/{roadmap_id}", response_model=ApiResponse[RoadmapResponse], summary="Roadmap detail")
async def get_roadmap(roadmap_id: str, user: User = Depends(require_applicant),
                      services: ServiceFactory = Depends(get_services)):
    bundle = await services.roadmaps.get(user, roadmap_id)
    return ApiResponse(data=RoadmapResponse.from_bundle(bundle), degraded=bundle.roadmap.degraded)


# --- job recommendations -------------------------------------------------------------
@router.post("/recommendations", response_model=ApiResponse[RecommendationResponse],
             summary="Recommend open jobs that fit a CV profile (scores computed from stored data)")
async def recommend_jobs(body: RecommendationRequest, user: User = Depends(require_applicant),
                         services: ServiceFactory = Depends(get_services)):
    items, degraded, warnings = await services.recommendations.recommend(user, body.profile_id, body.limit)
    return ApiResponse(
        data=RecommendationResponse(profile_id=body.profile_id, items=[
            RecommendedJob(
                job=JobBrief.from_entity(r.job), match_id=r.match.id, score=r.match.score,  # type: ignore[arg-type]
                must_have_coverage=r.match.must_have_coverage, experience_fit=r.match.experience_fit,
                breakdown=score_breakdown(r.match, r.job),
                matched_skills=skill_names(r.match, r.job, {"match"}),
                partial_skills=skill_names(r.match, r.job, {"partial"}),
                missing_skills=skill_names(r.match, r.job, {"missing"}),
                explanation=r.explanation,
            ) for r in items
        ]),
        degraded=degraded, warnings=warnings,
    )


# --- applications -------------------------------------------------------------------
@router.get("/applications", response_model=ApiResponse[list[ApplicationResponse]], summary="Jobs I applied to")
async def my_applications(user: User = Depends(require_applicant), services: ServiceFactory = Depends(get_services)):
    return ApiResponse(data=[
        ApplicationResponse(id=a.id, job=JobBrief.from_entity(j), profile_id=a.profile_id, status=a.status,  # type: ignore[arg-type]
                            created_at=a.created_at)
        for a, j in await services.applications.list_mine(user)
    ])
