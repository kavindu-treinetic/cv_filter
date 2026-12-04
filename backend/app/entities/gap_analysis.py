from datetime import datetime

from pydantic import BaseModel, Field

from app.entities.base import Entity, PyObjectId, utcnow


class GapExplanation(BaseModel):
    requirement_key: str
    text: str


class GapAnalysis(Entity):
    applicant_id: PyObjectId
    match_id: PyObjectId
    summary: str
    explanations: list[GapExplanation] = Field(default_factory=list)
    degraded: bool = False
    created_at: datetime = Field(default_factory=utcnow)
