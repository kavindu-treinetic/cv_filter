from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    api: Literal["ok"]
    mongo: Literal["ok", "down"]
    llm: Literal["ok", "degraded", "down"]
    llm_circuit: Literal["closed", "open", "half_open"]
    llm_calls_last_hour: dict[str, int]
    doc_support: bool
