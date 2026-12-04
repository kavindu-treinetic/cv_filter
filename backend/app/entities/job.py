from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow

Importance = Literal["must_have", "nice_to_have"]
JobVisibility = Literal["public", "private"]
JobStatus = Literal["open", "closed"]
EmploymentType = Literal["full_time", "part_time", "contract", "internship"]
Seniority = Literal["intern", "junior", "mid", "senior", "lead"]

DEFAULT_WEIGHT: dict[str, float] = {"must_have": 2.0, "nice_to_have": 1.0}


class Requirement(BaseModel):
    key: str
    name: str
    category: str
    importance: Importance
    min_years: float | None = None
    weight: float


class Job(Entity):
    created_by: PyObjectId
    visibility: JobVisibility
    title: str
    company: str | None = None
    location: str | None = None
    employment_type: EmploymentType | None = None
    description: str
    seniority: Seniority | None = None
    min_total_years: float | None = None
    requirements: list[Requirement] = Field(default_factory=list)
    requirement_keys: list[str] = Field(default_factory=list)
    status: JobStatus = "open"
    version: int = 1
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)

    def requirement_by_key(self, key: str) -> Requirement | None:
        return next((r for r in self.requirements if r.key == key), None)
