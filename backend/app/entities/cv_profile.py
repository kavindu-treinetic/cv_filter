from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow

ProfileSource = Literal["applicant", "recruiter_upload"]
ProfileStatus = Literal["processing", "ready", "degraded", "failed"]
SkillSource = Literal["taxonomy", "llm"]
EducationLevel = Literal["none", "diploma", "bachelor", "master", "phd"]


class ProfileSkill(BaseModel):
    key: str                      # canonical lowercase key, e.g. "kubernetes"
    name: str                     # display name, e.g. "Kubernetes"
    raw: str                      # as written in the CV, e.g. "k8s"
    category: str
    years: float | None = None    # only when stated in the CV
    evidence: str                 # verbatim CV snippet (<=160 chars)
    sources: list[SkillSource]
    mentions: int = 1


class Education(BaseModel):
    level: EducationLevel
    field: str | None = None


class CvProfile(Entity):
    """Anonymised, grounded skill profile. No name/contact/raw text: see docs/DATABASE.md §3.3."""

    file_id: PyObjectId
    owner_id: PyObjectId
    source: ProfileSource
    label: str
    extractor_version: int
    status: ProfileStatus
    skills: list[ProfileSkill] = Field(default_factory=list)
    skill_keys: list[str] = Field(default_factory=list)
    total_years_experience: float | None = None
    job_titles: list[str] = Field(default_factory=list)
    highest_education: Education | None = None
    certifications: list[str] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=utcnow)

    def skill_by_key(self, key: str) -> ProfileSkill | None:
        return next((s for s in self.skills if s.key == key), None)
