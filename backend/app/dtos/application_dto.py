from datetime import datetime

from pydantic import BaseModel

from app.dtos.job_dto import JobBrief
from app.entities.application import ApplicationStatus


class ApplyRequest(BaseModel):
    profile_id: str


class UpdateApplicationRequest(BaseModel):
    status: ApplicationStatus


class ApplicationResponse(BaseModel):
    id: str
    job: JobBrief
    profile_id: str
    status: ApplicationStatus
    created_at: datetime


class ApplicantContact(BaseModel):
    full_name: str
    email: str


class JobApplicationResponse(BaseModel):
    """Recruiter view of one application (score read from match_results)."""

    id: str
    profile_id: str
    label: str
    applicant: ApplicantContact
    status: ApplicationStatus
    score: float | None
    must_have_coverage: float | None
    created_at: datetime


class ApplicationStatusResponse(BaseModel):
    id: str
    status: ApplicationStatus
