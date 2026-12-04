from pydantic import BaseModel

from app.entities.cv_profile import CvProfile
from app.entities.job import Importance, Job
from app.entities.match_result import MatchItem, MatchResult, MatchStatus, ReasonCode
from app.services.matching_service import EXPERIENCE_WEIGHT, ITEM_VALUE, SKILL_WEIGHT


class MatchItemResponse(BaseModel):
    requirement_key: str
    requirement_name: str
    importance: Importance
    min_years: float | None
    status: MatchStatus
    reason_code: ReasonCode
    cv_skill_key: str | None
    cv_skill_name: str | None
    evidence: str | None  # verbatim quote from the CV

    @classmethod
    def build(cls, item: MatchItem, job: Job, profile: CvProfile | None) -> "MatchItemResponse":
        req = job.requirement_by_key(item.requirement_key)
        skill = profile.skill_by_key(item.cv_skill_key) if (profile and item.cv_skill_key) else None
        return cls(
            requirement_key=item.requirement_key,
            requirement_name=req.name if req else item.requirement_key,
            importance=req.importance if req else "nice_to_have",
            min_years=req.min_years if req else None,
            status=item.status,
            reason_code=item.reason_code,
            cv_skill_key=item.cv_skill_key,
            cv_skill_name=skill.name if skill else None,
            evidence=skill.evidence if skill else None,
        )


class ScoreBreakdown(BaseModel):
    """How the 0-100 score is made up (points). The three parts sum to `score`; `penalty` is what the
    must-have rule removed. *_max = the most each part could contribute for this job."""

    must_have: float
    must_have_max: float
    nice_to_have: float
    nice_to_have_max: float
    experience: float
    experience_max: float
    penalty: float
    must_have_matched: int
    must_have_total: int
    nice_to_have_matched: int
    nice_to_have_total: int


def score_breakdown(match: MatchResult, job: Job) -> ScoreBreakdown:
    total_weight = sum(r.weight for r in job.requirements) or 1.0
    parts = {"must_have": 0.0, "nice_to_have": 0.0}
    maxes = {"must_have": 0.0, "nice_to_have": 0.0}
    counts = {"must_have": [0, 0], "nice_to_have": [0, 0]}
    for item in match.items:
        req = job.requirement_by_key(item.requirement_key)
        if req is None:
            continue
        share = SKILL_WEIGHT * 100 * req.weight / total_weight
        parts[req.importance] += share * ITEM_VALUE[item.status]
        maxes[req.importance] += share
        counts[req.importance][1] += 1
        counts[req.importance][0] += item.status == "match"
    if not job.requirements:
        maxes = {"must_have": 0.0, "nice_to_have": 0.0}
    experience = EXPERIENCE_WEIGHT * 100 * match.experience_fit
    raw = parts["must_have"] + parts["nice_to_have"] + experience
    factor = match.score / raw if raw else 1.0  # 0.6 when the must-have penalty applied, else 1
    return ScoreBreakdown(
        must_have=round(parts["must_have"] * factor, 1), must_have_max=round(maxes["must_have"], 1),
        nice_to_have=round(parts["nice_to_have"] * factor, 1), nice_to_have_max=round(maxes["nice_to_have"], 1),
        experience=round(experience * factor, 1), experience_max=EXPERIENCE_WEIGHT * 100,
        penalty=round(max(0.0, raw - match.score), 1),
        must_have_matched=counts["must_have"][0], must_have_total=counts["must_have"][1],
        nice_to_have_matched=counts["nice_to_have"][0], nice_to_have_total=counts["nice_to_have"][1],
    )


class MatchScore(BaseModel):
    score: float
    must_have_coverage: float
    nice_to_have_coverage: float
    experience_fit: float
    breakdown: ScoreBreakdown

    @classmethod
    def build(cls, m: MatchResult, job: Job) -> "MatchScore":
        return cls(score=m.score, must_have_coverage=m.must_have_coverage,
                   nice_to_have_coverage=m.nice_to_have_coverage, experience_fit=m.experience_fit,
                   breakdown=score_breakdown(m, job))


def skill_names(match: MatchResult, job: Job, statuses: set[str]) -> list[str]:
    names = []
    for item in match.items:
        if item.status in statuses:
            req = job.requirement_by_key(item.requirement_key)
            names.append(req.name if req else item.requirement_key)
    return names
