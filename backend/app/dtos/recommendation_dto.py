from pydantic import BaseModel, Field

from app.dtos.job_dto import JobBrief
from app.dtos.match_dto import ScoreBreakdown


class RecommendationRequest(BaseModel):
    profile_id: str
    limit: int = Field(default=10, ge=1, le=20)


class RecommendedJob(BaseModel):
    job: JobBrief
    match_id: str
    score: float
    must_have_coverage: float
    experience_fit: float
    breakdown: ScoreBreakdown
    matched_skills: list[str]
    partial_skills: list[str]
    missing_skills: list[str]
    explanation: str | None


class RecommendationResponse(BaseModel):
    profile_id: str
    items: list[RecommendedJob]
