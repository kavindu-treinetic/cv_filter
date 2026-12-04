from datetime import datetime

from pydantic import BaseModel

from app.entities.cv_profile import CvProfile, Education, ProfileSkill, ProfileSource, ProfileStatus


class CreateProfileRequest(BaseModel):
    file_id: str


class ProfileResponse(BaseModel):
    id: str
    file_id: str
    source: ProfileSource
    label: str
    status: ProfileStatus
    skills: list[ProfileSkill]
    total_years_experience: float | None
    job_titles: list[str]
    highest_education: Education | None
    certifications: list[str]
    created_at: datetime

    @classmethod
    def from_entity(cls, p: CvProfile) -> "ProfileResponse":
        return cls(id=p.id, file_id=p.file_id, source=p.source, label=p.label, status=p.status,  # type: ignore[arg-type]
                   skills=p.skills, total_years_experience=p.total_years_experience, job_titles=p.job_titles,
                   highest_education=p.highest_education, certifications=p.certifications, created_at=p.created_at)


class ProfileSummaryResponse(BaseModel):
    id: str
    file_id: str
    file_name: str | None  # original upload name (only ever shown to the owner)
    label: str
    status: ProfileStatus
    skill_count: int
    total_years_experience: float | None
    created_at: datetime

    @classmethod
    def from_entity(cls, p: CvProfile, file_name: str | None = None) -> "ProfileSummaryResponse":
        return cls(id=p.id, file_id=p.file_id, file_name=file_name, label=p.label, status=p.status, skill_count=len(p.skills),  # type: ignore[arg-type]
                   total_years_experience=p.total_years_experience, created_at=p.created_at)
