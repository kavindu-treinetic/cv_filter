from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow

MatchStatus = Literal["match", "partial", "missing"]
ReasonCode = Literal["exact", "related", "years_below_min", "absent"]


class MatchItem(BaseModel):
    requirement_key: str
    status: MatchStatus
    cv_skill_key: str | None = None
    reason_code: ReasonCode


class MatchResult(Entity):
    """Deterministic score for one (profile, job) pair. Every comparison reads these."""

    profile_id: PyObjectId
    job_id: PyObjectId
    profile_extractor_version: int
    job_version: int
    score: float
    must_have_coverage: float
    nice_to_have_coverage: float
    experience_fit: float
    items: list[MatchItem] = Field(default_factory=list)
    explanation: str | None = None
    computed_at: datetime = Field(default_factory=utcnow)

    def is_current(self, profile_extractor_version: int, job_version: int) -> bool:
        return self.profile_extractor_version == profile_extractor_version and self.job_version == job_version
