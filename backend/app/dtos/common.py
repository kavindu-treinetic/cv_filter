"""Envelope shared by every endpoint.

Success: {"data": ..., "degraded": false, "warnings": []}
Error:   {"error": {"code": "...", "message": "...", "details": ...}}
"""

from typing import Any, Generic, TypeVar

from pydantic import BaseModel, Field

T = TypeVar("T")


class ApiResponse(BaseModel, Generic[T]):
    data: T
    degraded: bool = Field(False, description="True when the AI part used a deterministic fallback")
    warnings: list[str] = Field(default_factory=list)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    size: int


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorResponse(BaseModel):
    error: ErrorBody


class MessageResponse(BaseModel):
    message: str


def ok(data: Any, degraded: bool = False, warnings: list[str] | None = None) -> dict:
    return {"data": data, "degraded": degraded, "warnings": warnings or []}
