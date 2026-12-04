"""Time-bound upskilling roadmap.

Code decides the phase grid and which gap skills each phase focuses on (so the plan always fits the
requested timeframe and only targets real gaps). The LLM only writes the content of each phase.
"""

import logging
import math

from app.ai import fallback
from app.ai.llm_gateway import LLMGateway
from app.ai.llm_schemas import LlmRoadmap
from app.ai.prompts import roadmap as prompt
from app.core.exceptions import LLMUnavailableError, NotFoundError
from app.dtos.roadmap_dto import CreateRoadmapRequest, RoadmapBundle
from app.entities.job import Job
from app.entities.match_result import MatchResult
from app.entities.roadmap import Roadmap, RoadmapPhase
from app.entities.user import User
from app.repositories.job_repository import JobRepository
from app.repositories.roadmap_repository import RoadmapRepository
from app.services.gap_analysis_service import GapAnalysisService

logger = logging.getLogger(__name__)

_PRIORITY = {("must_have", "missing"): 0, ("must_have", "partial"): 1,
             ("nice_to_have", "missing"): 2, ("nice_to_have", "partial"): 3}


def phase_length(weeks: int) -> int:
    return 1 if weeks <= 4 else 2 if weeks <= 12 else 4


def plan_phases(weeks: int, focus_keys: list[str]) -> list[tuple[int, int, list[str]]]:
    """Fixed grid of (week_start, week_end, focus_keys) covering weeks 1..N without gaps/overlaps.

    Skills are spread in priority order; with fewer skills than phases a skill spans several phases."""
    length = phase_length(weeks)
    count = math.ceil(weeks / length)
    k = len(focus_keys)
    phases = []
    for p in range(count):
        start, end = p * length + 1, min((p + 1) * length, weeks)
        if k == 0:
            keys: list[str] = []
        else:
            lo = math.floor(p * k / count)
            hi = max(lo + 1, math.floor((p + 1) * k / count))
            keys = focus_keys[lo:hi]
        phases.append((start, end, keys))
    return phases


def focus_skills(match: MatchResult, job: Job) -> list[str]:
    gaps = []
    for item in match.items:
        req = job.requirement_by_key(item.requirement_key)
        if req and item.status != "match":
            gaps.append((_PRIORITY[(req.importance, item.status)], -req.weight, req.key))
    if gaps:
        return [key for *_, key in sorted(gaps)]
    # no gaps: deepen the must-haves instead
    return [r.key for r in job.requirements if r.importance == "must_have"] or job.requirement_keys[:3]


class RoadmapService:
    def __init__(self, roadmaps: RoadmapRepository, jobs: JobRepository, gap_service: GapAnalysisService,
                 llm: LLMGateway) -> None:
        self.roadmaps = roadmaps
        self.jobs = jobs
        self.gap_service = gap_service
        self.llm = llm

    async def create(self, user: User, req: CreateRoadmapRequest) -> tuple[RoadmapBundle, list[str]]:
        bundle = await self.gap_service.get(user, req.gap_analysis_id)
        job, match, profile = bundle.job, bundle.match, bundle.profile
        grid = plan_phases(req.timeframe_weeks, focus_skills(match, job))
        name = {r.key: r.name for r in job.requirements}

        phases_in = [
            {"phase_index": i, "weeks": f"{s}-{e}", "hours_budget": (e - s + 1) * req.hours_per_week,
             "focus_skills": [name.get(k, k) for k in keys]}
            for i, (s, e, keys) in enumerate(grid)
        ]

        def check(out: LlmRoadmap) -> list[str]:
            if [p.phase_index for p in out.phases] != list(range(len(grid))):
                return [f"return exactly {len(grid)} phases with phase_index 0..{len(grid) - 1} in order"]
            if any(not p.objectives or not p.activities or not p.project.strip() for p in out.phases):
                return ["every phase needs objectives, activities and a project"]
            return []

        degraded = False
        try:
            out = await self.llm.generate(
                task="roadmap", system=prompt.SYSTEM,
                user=prompt.build_user(job.title, req.hours_per_week,
                                       [s.name for s in profile.skills] if profile else [], phases_in),
                schema=LlmRoadmap, temperature=0.4, check=check,
            )
            contents = [p.model_dump(include={"objectives", "activities", "project", "milestone"}) for p in out.phases]
        except LLMUnavailableError as exc:
            logger.warning("Roadmap degraded: %s", exc)
            degraded = True
            contents = [
                fallback.roadmap_phase([name.get(k, k) for k in keys], (e - s + 1) * req.hours_per_week,
                                       i == len(grid) - 1)
                for i, (s, e, keys) in enumerate(grid)
            ]

        phases = [
            RoadmapPhase(week_start=s, week_end=e, focus_skill_keys=keys,
                         objectives=c["objectives"][:4], activities=c["activities"][:5],
                         project=c["project"], milestone=c["milestone"])
            for (s, e, keys), c in zip(grid, contents)
        ]
        roadmap = await self.roadmaps.insert(
            Roadmap(applicant_id=user.id, gap_analysis_id=bundle.gap.id,  # type: ignore[arg-type]
                    timeframe_weeks=req.timeframe_weeks, hours_per_week=req.hours_per_week,
                    phases=phases, degraded=degraded)
        )
        warnings = ["AI roadmap unavailable: showing a standard plan."] if degraded else []
        return RoadmapBundle(roadmap=roadmap, job=job), warnings

    async def get(self, user: User, roadmap_id: str) -> RoadmapBundle:
        roadmap = await self.roadmaps.get_by_id(roadmap_id)
        if roadmap is None or roadmap.applicant_id != user.id:
            raise NotFoundError("Roadmap not found")
        bundle = await self.gap_service.get(user, roadmap.gap_analysis_id)
        return RoadmapBundle(roadmap=roadmap, job=bundle.job)

    async def list_own(self, user: User) -> list[Roadmap]:
        return await self.roadmaps.list_by_applicant(user.id)  # type: ignore[arg-type]
