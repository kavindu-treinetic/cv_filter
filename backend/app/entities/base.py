"""Base entity: a Pydantic model mirroring one MongoDB document.

ObjectIds are exposed as `str` inside the app; repositories convert `_id`,
`*_id` and `*_ids` fields back to ObjectId when writing.
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field


def _oid_to_str(value: Any) -> Any:
    return str(value) if isinstance(value, ObjectId) else value


PyObjectId = Annotated[str, BeforeValidator(_oid_to_str)]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Entity(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    id: PyObjectId | None = Field(default=None, alias="_id")
