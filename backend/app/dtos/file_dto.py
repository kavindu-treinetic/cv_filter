from datetime import datetime

from pydantic import BaseModel

from app.entities.file import FileKind, StoredFile


class FileResponse(BaseModel):
    id: str
    kind: FileKind
    original_name: str
    mime_type: str
    size_bytes: int
    created_at: datetime

    @classmethod
    def from_entity(cls, f: StoredFile) -> "FileResponse":
        return cls(id=f.id, kind=f.kind, original_name=f.original_name, mime_type=f.mime_type,  # type: ignore[arg-type]
                   size_bytes=f.size_bytes, created_at=f.created_at)
