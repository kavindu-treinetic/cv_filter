from dataclasses import dataclass
from datetime import datetime

from pydantic import BaseModel, Field, model_validator

from app.dtos.job_dto import JobBrief
from app.dtos.match_dto import MatchItemResponse, MatchScore
from app.entities.cv_profile import CvProfile
from app.entities.gap_analysis import GapAnalysis
from app.entities.job import Job
from app.entities.match_result import MatchResult


class CreateGapAnalysisRequest(BaseModel):
    profile_id: str
    job_id: str | None = Field(default=None, description="An existing job posting")
    jd_text: str | None = Field(default=None, min_length=30, max_length=15_000, description="Or paste a JD")
    jd_file_id: str | None = Field(default=None, description="Or an uploaded JD file (kind=jd)")

    @model_validator(mode="after")
    def _exactly_one_target(self) -> "CreateGapAnalysisRequest":
        if sum(x is not None for x in (self.job_id, self.jd_text, self.jd_file_id)) != 1:
            raise ValueError("Provide exactly one of 'job_id', 'jd_text' or 'jd_file_id'")
        return self


class GapItemResponse(MatchItemResponse):
    explanation: str


@dataclass
class GapAnalysisBundle:
    gap: GapAnalysis
    match: MatchResult
    job: Job
    profile: CvProfile | None


class GapAnalysisResponse(BaseModel):
    id: str
    profile_id: str
    job: JobBrief
    match: MatchScore
    have: list[GapItemResponse] = Field(description="'What You Have': status match/partial")
    have_not: list[GapItemResponse] = Field(description="'What You Haven't': status missing/partial")
    summary: str
    degraded: bool
    created_at: datetime

    @classmethod
    def from_bundle(cls, b: GapAnalysisBundle) -> "GapAnalysisResponse":
        texts = {e.requirement_key: e.text for e in b.gap.explanations}
        have, have_not = [], []
        for item in b.match.items:
            base = MatchItemResponse.build(item, b.job, b.profile)
            gap_item = GapItemResponse(**base.model_dump(), explanation=texts.get(item.requirement_key, ""))
            if item.status == "match":
                have.append(gap_item)
            elif item.status == "missing":
                have_not.append(gap_item)
            else:  # partial: something there, something lacking -> shown in both columns
                have.append(gap_item)
                have_not.append(gap_item)
        order = {"must_have": 0, "nice_to_have": 1}
        have_not.sort(key=lambda i: (order[i.importance], i.status != "missing"))
        return cls(
            id=b.gap.id, profile_id=b.match.profile_id, job=JobBrief.from_entity(b.job),  # type: ignore[arg-type]
            match=MatchScore.build(b.match, b.job), have=have, have_not=have_not, summary=b.gap.summary,
            degraded=b.gap.degraded, created_at=b.gap.created_at,
        )


class GapAnalysisSummary(BaseModel):
    id: str
    job: JobBrief
    score: float
    degraded: bool
    created_at: datetime
