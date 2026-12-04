from datetime import datetime
from typing import Literal

from pydantic import Field

from app.entities.base import Entity, PyObjectId, utcnow

ApplicationStatus = Literal["submitted", "shortlisted", "rejected"]


class Application(Entity):
    job_id: PyObjectId
    applicant_id: PyObjectId
    profile_id: PyObjectId
    status: ApplicationStatus = "submitted"
    created_at: datetime = Field(default_factory=utcnow)
