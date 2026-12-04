from datetime import datetime

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow


class RoadmapPhase(BaseModel):
    week_start: int
    week_end: int
    focus_skill_keys: list[str]
    objectives: list[str]
    activities: list[str]
    project: str
    milestone: str


class Roadmap(Entity):
    applicant_id: PyObjectId
    gap_analysis_id: PyObjectId
    timeframe_weeks: int
    hours_per_week: int
    phases: list[RoadmapPhase] = Field(default_factory=list)
    degraded: bool = False
    created_at: datetime = Field(default_factory=utcnow)
