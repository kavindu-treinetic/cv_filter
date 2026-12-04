from datetime import datetime

from pydantic import BaseModel, Field, model_validator

from app.dtos.match_dto import ScoreBreakdown
from app.entities.evaluation import EvaluationStatus, Progress


class CreateEvaluationRequest(BaseModel):
    file_ids: list[str] = Field(default_factory=list, max_length=10, description="Uploaded CV files (kind=cv)")
    profile_ids: list[str] = Field(default_factory=list, max_length=20, description="Already extracted profiles")
    include_applicants: bool = Field(default=False, description="Add every applicant who applied to this job")

    @model_validator(mode="after")
    def _something_to_evaluate(self) -> "CreateEvaluationRequest":
        if not self.file_ids and not self.profile_ids and not self.include_applicants:
            raise ValueError("Provide file_ids, profile_ids or include_applicants=true")
        return self


class RankedCandidate(BaseModel):
    rank: int
    profile_id: str
    label: str
    match_id: str
    score: float
    must_have_coverage: float
    nice_to_have_coverage: float
    experience_fit: float
    total_years_experience: float | None
    breakdown: ScoreBreakdown
    matched_skills: list[str]
    partial_skills: list[str]
    missing_skills: list[str]


class RecommendationView(BaseModel):
    profile_id: str
    label: str
    runner_up_id: str | None
    runner_up_label: str | None
    reasoning: str
    risks: list[str]
    interview_questions: list[str]


class EvaluationResponse(BaseModel):
    id: str
    job_id: str
    status: EvaluationStatus
    progress: Progress
    ranking: list[RankedCandidate]
    recommendation: RecommendationView | None
    stale: bool = Field(description="True if the job's requirements changed after this run")
    degraded: bool
    warnings: list[str]
    error: str | None
    created_at: datetime
    finished_at: datetime | None


class EvaluationSummary(BaseModel):
    id: str
    status: EvaluationStatus
    progress: Progress
    candidate_count: int
    created_at: datetime
    finished_at: datetime | None
