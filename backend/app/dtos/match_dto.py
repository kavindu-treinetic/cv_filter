from pydantic import BaseModel

from app.entities.cv_profile import CvProfile
from app.entities.job import Importance, Job
from app.entities.match_result import MatchItem, MatchResult, MatchStatus, ReasonCode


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


class MatchScore(BaseModel):
    score: float
    must_have_coverage: float
    nice_to_have_coverage: float
    experience_fit: float

    @classmethod
    def from_entity(cls, m: MatchResult) -> "MatchScore":
        return cls(score=m.score, must_have_coverage=m.must_have_coverage,
                   nice_to_have_coverage=m.nice_to_have_coverage, experience_fit=m.experience_fit)


def skill_names(match: MatchResult, job: Job, statuses: set[str]) -> list[str]:
    names = []
    for item in match.items:
        if item.status in statuses:
            req = job.requirement_by_key(item.requirement_key)
            names.append(req.name if req else item.requirement_key)
    return names
