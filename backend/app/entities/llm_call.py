from datetime import datetime
from typing import Literal

from pydantic import Field

from app.entities.base import Entity, utcnow

LlmOutcome = Literal["ok", "recovered", "failed", "circuit_open"]


class LlmCall(Entity):
    """Metadata only: no prompts, no responses, no personal data. Expires after 7 days."""

    task: str
    model: str
    attempts: int
    latency_ms: int
    outcome: LlmOutcome
    error_code: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
