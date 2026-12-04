from dataclasses import dataclass
from datetime import datetime

from pydantic import BaseModel, Field

from app.entities.job import Job
from app.entities.roadmap import Roadmap


class CreateRoadmapRequest(BaseModel):
    gap_analysis_id: str
    timeframe_weeks: int = Field(ge=1, le=52, description="e.g. 4 (1 month), 12 (3 months), 26 (6 months)")
    hours_per_week: int = Field(default=10, ge=1, le=40)


class FocusSkill(BaseModel):
    key: str
    name: str


class RoadmapPhaseResponse(BaseModel):
    week_start: int
    week_end: int
    focus_skills: list[FocusSkill]
    objectives: list[str]
    activities: list[str]
    project: str
    milestone: str


@dataclass
class RoadmapBundle:
    roadmap: Roadmap
    job: Job


class RoadmapResponse(BaseModel):
    id: str
    gap_analysis_id: str
    job_title: str
    timeframe_weeks: int
    hours_per_week: int
    phases: list[RoadmapPhaseResponse]
    degraded: bool
    created_at: datetime

    @classmethod
    def from_bundle(cls, b: RoadmapBundle) -> "RoadmapResponse":
        r, job = b.roadmap, b.job
        phases = [
            RoadmapPhaseResponse(
                week_start=p.week_start, week_end=p.week_end,
                focus_skills=[FocusSkill(key=k, name=(job.requirement_by_key(k).name if job.requirement_by_key(k) else k))
                              for k in p.focus_skill_keys],
                objectives=p.objectives, activities=p.activities, project=p.project, milestone=p.milestone,
            )
            for p in r.phases
        ]
        return cls(id=r.id, gap_analysis_id=r.gap_analysis_id, job_title=job.title,  # type: ignore[arg-type]
                   timeframe_weeks=r.timeframe_weeks, hours_per_week=r.hours_per_week, phases=phases,
                   degraded=r.degraded, created_at=r.created_at)


class RoadmapSummary(BaseModel):
    id: str
    gap_analysis_id: str
    timeframe_weeks: int
    hours_per_week: int
    degraded: bool
    created_at: datetime
