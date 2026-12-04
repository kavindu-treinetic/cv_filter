from datetime import datetime
from typing import Literal

from pydantic import Field

from app.entities.base import Entity, PyObjectId, utcnow

FileKind = Literal["cv", "jd"]


class StoredFile(Entity):
    owner_id: PyObjectId
    kind: FileKind
    original_name: str
    stored_name: str          # "<uuid>.<ext>" inside UPLOAD_DIR
    mime_type: str
    size_bytes: int
    sha256: str
    created_at: datetime = Field(default_factory=utcnow)

    @property
    def extension(self) -> str:
        return self.stored_name.rsplit(".", 1)[-1].lower()
