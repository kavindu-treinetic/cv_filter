from datetime import datetime
from typing import Literal

from pydantic import Field

from app.entities.base import Entity, utcnow

Role = Literal["applicant", "recruiter"]


class User(Entity):
    email: str
    password_hash: str
    role: Role
    full_name: str
    company_name: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
