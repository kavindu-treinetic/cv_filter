from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow

EvaluationStatus = Literal["queued", "running", "done", "failed"]


class Progress(BaseModel):
    done: int = 0
    total: int = 0


class RankingEntry(BaseModel):
    profile_id: PyObjectId
    match_id: PyObjectId
    rank: int
    score: float


class Recommendation(BaseModel):
    profile_id: PyObjectId
    runner_up_id: PyObjectId | None = None
    reasoning: str
    risks: list[str] = Field(default_factory=list)
    interview_questions: list[str] = Field(default_factory=list)


class Evaluation(Entity):
    job_id: PyObjectId
    recruiter_id: PyObjectId
    job_version: int
    profile_ids: list[PyObjectId] = Field(default_factory=list)
    status: EvaluationStatus = "queued"
    progress: Progress = Field(default_factory=Progress)
    ranking: list[RankingEntry] = Field(default_factory=list)
    recommendation: Recommendation | None = None
    degraded: bool = False
    warnings: list[str] = Field(default_factory=list)
    error: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
    finished_at: datetime | None = None
