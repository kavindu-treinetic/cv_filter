import hashlib
import logging
import uuid
from pathlib import Path

from app.core.config import Settings
from app.core.exceptions import NotFoundError, PayloadTooLargeError, UnsupportedFileError
from app.entities.file import FileKind, StoredFile
from app.entities.user import User
from app.parsers.file_types import ALLOWED, matches_magic
from app.repositories.application_repository import ApplicationRepository
from app.repositories.base_repository import to_object_ids
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.file_repository import FileRepository
from app.repositories.gap_analysis_repository import GapAnalysisRepository
from app.repositories.match_result_repository import MatchResultRepository
from app.repositories.roadmap_repository import RoadmapRepository

logger = logging.getLogger(__name__)


class FileService:
    def __init__(
        self,
        files: FileRepository,
        profiles: CvProfileRepository,
        matches: MatchResultRepository,
        gaps: GapAnalysisRepository,
        roadmaps: RoadmapRepository,
        applications: ApplicationRepository,
        settings: Settings,
    ) -> None:
        self.files = files
        self.profiles = profiles
        self.matches = matches
        self.gaps = gaps
        self.roadmaps = roadmaps
        self.applications = applications
        self.settings = settings

    def path_of(self, f: StoredFile) -> Path:
        return Path(self.settings.upload_dir) / f.stored_name

    async def upload(self, user: User, kind: FileKind, filename: str, data: bytes) -> StoredFile:
        if len(data) > self.settings.max_upload_bytes:
            raise PayloadTooLargeError(f"File is larger than {self.settings.max_upload_mb} MB")
        if not data:
            raise UnsupportedFileError("The file is empty", code="EMPTY_FILE")
        ext = Path(filename or "").suffix.lower().lstrip(".")
        if ext not in ALLOWED:
            raise UnsupportedFileError("Only .pdf, .doc and .docx files are accepted", code="FILE_TYPE_NOT_ALLOWED")
        if not matches_magic(ext, data):
            raise UnsupportedFileError(f"The file content is not a valid .{ext} document", code="FILE_CONTENT_MISMATCH")

        sha256 = hashlib.sha256(data).hexdigest()
        existing = await self.files.find_by_owner_and_sha(user.id, sha256)  # type: ignore[arg-type]
        if existing and self.path_of(existing).exists():
            return existing  # same user, same bytes: reuse (and its cached profile)

        upload_dir = Path(self.settings.upload_dir)
        upload_dir.mkdir(parents=True, exist_ok=True)
        stored_name = f"{uuid.uuid4().hex}.{ext}"
        (upload_dir / stored_name).write_bytes(data)

        if existing:  # db row without file on disk: repair it
            return await self.files.update_fields(existing.id, {"stored_name": stored_name})  # type: ignore[arg-type, return-value]
        return await self.files.insert(
            StoredFile(
                owner_id=user.id,  # type: ignore[arg-type]
                kind=kind,
                original_name=Path(filename).name[:200],
                stored_name=stored_name,
                mime_type=ALLOWED[ext],
                size_bytes=len(data),
                sha256=sha256,
            )
        )

    async def list_own(self, user: User, kind: FileKind | None) -> list[StoredFile]:
        return await self.files.list_by_owner(user.id, kind)  # type: ignore[arg-type]

    async def get_owned(self, user: User, file_id: str) -> StoredFile:
        f = await self.files.get_by_id(file_id)
        if f is None or f.owner_id != user.id:
            raise NotFoundError("File not found")
        return f

    async def delete(self, user: User, file_id: str) -> None:
        """Delete the file and everything derived from it (docs/DATABASE.md §5)."""
        f = await self.get_owned(user, file_id)
        profile_ids = await self.profiles.ids_by_file_ids([f.id])  # type: ignore[list-item]
        if profile_ids:
            match_ids = await self.matches.ids_by_profile_ids(profile_ids)
            gap_ids = await self.gaps.ids_by_match_ids(match_ids)
            await self.roadmaps.delete_many({"gap_analysis_id": {"$in": to_object_ids(gap_ids)}})
            await self.gaps.delete_many({"_id": {"$in": to_object_ids(gap_ids)}})
            await self.matches.delete_many({"_id": {"$in": to_object_ids(match_ids)}})
            await self.applications.delete_by_profile_ids(profile_ids)
            await self.profiles.delete_many({"_id": {"$in": to_object_ids(profile_ids)}})
        await self.files.delete_by_id(f.id)  # type: ignore[arg-type]
        try:
            self.path_of(f).unlink(missing_ok=True)
        except OSError as exc:
            logger.warning("Could not delete %s: %s", f.stored_name, exc)
