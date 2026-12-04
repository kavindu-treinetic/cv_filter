"""Deterministic CV-vs-job scoring (docs/PLAN.md §6.3). No LLM involved.

Results are cached in `match_results`; every comparison in the app reads from there.
"""

from app.ai.taxonomy import Taxonomy
from app.entities.base import utcnow
from app.entities.cv_profile import CvProfile
from app.entities.job import Job
from app.entities.match_result import MatchItem, MatchResult
from app.repositories.match_result_repository import MatchResultRepository

ITEM_VALUE = {"match": 1.0, "partial": 0.5, "missing": 0.0}
SKILL_WEIGHT = 0.75
EXPERIENCE_WEIGHT = 0.25
MUST_HAVE_PENALTY_BELOW = 0.5
MUST_HAVE_PENALTY = 0.6
UNKNOWN_EXPERIENCE_FIT = 0.5


def compute_match(profile: CvProfile, job: Job, taxonomy: Taxonomy) -> MatchResult:
    skills = {s.key: s for s in profile.skills}
    items: list[MatchItem] = []
    weighted = total_weight = 0.0
    must_total = must_hit = nice_total = nice_hit = 0

    for req in job.requirements:
        skill = skills.get(req.key)
        if skill is not None:
            if req.min_years and skill.years is not None and skill.years < req.min_years:
                item = MatchItem(requirement_key=req.key, status="partial", cv_skill_key=skill.key,
                                 reason_code="years_below_min")
            else:
                item = MatchItem(requirement_key=req.key, status="match", cv_skill_key=skill.key, reason_code="exact")
        else:
            related = [k for k in taxonomy.related(req.key) if k in skills]
            if related:
                best = max(related, key=lambda k: skills[k].mentions)
                item = MatchItem(requirement_key=req.key, status="partial", cv_skill_key=best, reason_code="related")
            else:
                item = MatchItem(requirement_key=req.key, status="missing", reason_code="absent")
        items.append(item)

        value = ITEM_VALUE[item.status]
        weighted += req.weight * value
        total_weight += req.weight
        if req.importance == "must_have":
            must_total += 1
            must_hit += item.status == "match"
        else:
            nice_total += 1
            nice_hit += item.status == "match"

    skill_score = weighted / total_weight if total_weight else 0.0
    must_cov = must_hit / must_total if must_total else 1.0
    nice_cov = nice_hit / nice_total if nice_total else 1.0

    if not job.min_total_years:
        experience_fit = 1.0
    elif profile.total_years_experience is None:
        experience_fit = UNKNOWN_EXPERIENCE_FIT
    else:
        experience_fit = min(1.0, profile.total_years_experience / job.min_total_years)

    score = 100 * (SKILL_WEIGHT * skill_score + EXPERIENCE_WEIGHT * experience_fit)
    if must_total and must_cov < MUST_HAVE_PENALTY_BELOW:
        score *= MUST_HAVE_PENALTY

    return MatchResult(
        profile_id=profile.id,  # type: ignore[arg-type]
        job_id=job.id,  # type: ignore[arg-type]
        profile_extractor_version=profile.extractor_version,
        job_version=job.version,
        score=round(score, 1),
        must_have_coverage=round(must_cov, 3),
        nice_to_have_coverage=round(nice_cov, 3),
        experience_fit=round(experience_fit, 3),
        items=items,
        explanation=None,
        computed_at=utcnow(),
    )


class MatchingService:
    def __init__(self, matches: MatchResultRepository, taxonomy: Taxonomy) -> None:
        self.matches = matches
        self.taxonomy = taxonomy

    async def get_or_compute(self, profile: CvProfile, job: Job) -> MatchResult:
        """Reuse the stored result if both sides are unchanged, else recompute and upsert."""
        stored = await self.matches.find_pair(profile.id, job.id)  # type: ignore[arg-type]
        if stored and stored.is_current(profile.extractor_version, job.version):
            return stored
        return await self.matches.upsert(compute_match(profile, job, self.taxonomy))
