import asyncio
import logging

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.ai.extraction import CvExtractor
from app.core.config import Settings
from app.core.exceptions import NotFoundError, UnprocessableDocumentError, ValidationFailedError
from app.entities.cv_profile import CvProfile
from app.entities.user import User
from app.parsers.factory import extract_text
from app.repositories.application_repository import ApplicationRepository
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.job_repository import JobRepository
from app.services.file_service import FileService

logger = logging.getLogger(__name__)

MIN_TEXT_CHARS = 50


class ProfileService:
    def __init__(
        self,
        file_service: FileService,
        profiles: CvProfileRepository,
        applications: ApplicationRepository,
        jobs: JobRepository,
        extractor: CvExtractor,
        settings: Settings,
    ) -> None:
        self.file_service = file_service
        self.profiles = profiles
        self.applications = applications
        self.jobs = jobs
        self.extractor = extractor
        self.settings = settings

    async def create_from_file(self, user: User, file_id: str) -> tuple[CvProfile, list[str]]:
        """Parse -> grounded extraction -> save. Raw text is never persisted.

        Returns (profile, warnings). Cached per (file, extractor_version)."""
        f = await self.file_service.get_owned(user, file_id)
        if f.kind != "cv":
            raise ValidationFailedError("This file was uploaded as a job description, not a CV", code="NOT_A_CV")
        cached = await self.profiles.find_by_file(f.id, self.settings.extractor_version)  # type: ignore[arg-type]
        if cached:
            return cached, []

        text = await asyncio.to_thread(extract_text, str(self.file_service.path_of(f)), f.extension)
        if len(text.strip()) < MIN_TEXT_CHARS:
            raise UnprocessableDocumentError(
                "No readable text found. Scanned/image-only documents are not supported.", code="NO_TEXT_LAYER"
            )

        result = await self.extractor.extract(text)
        new_id = ObjectId()
        source = "recruiter_upload" if user.role == "recruiter" else "applicant"
        if source == "recruiter_upload":
            label = f"Candidate {await self.profiles.count_by_owner_and_source(user.id, source) + 1}"  # type: ignore[arg-type]
        else:
            label = f"Candidate {str(new_id)[-5:].upper()}"

        profile = CvProfile(
            _id=str(new_id),
            file_id=f.id,  # type: ignore[arg-type]
            owner_id=user.id,  # type: ignore[arg-type]
            source=source,
            label=label,
            extractor_version=self.settings.extractor_version,
            status="degraded" if result.degraded else "ready",
            skills=result.skills,
            skill_keys=[s.key for s in result.skills],
            total_years_experience=result.total_years_experience,
            job_titles=result.job_titles,
            highest_education=result.highest_education,
            certifications=result.certifications,
        )
        try:
            profile = await self.profiles.insert(profile)
        except DuplicateKeyError:
            existing = await self.profiles.find_by_file(f.id, self.settings.extractor_version)  # type: ignore[arg-type]
            if existing:
                return existing, []
            raise

        warnings = []
        if result.degraded:
            warnings.append("AI extraction unavailable: only skills from the built-in skill list were detected.")
        if result.dropped_terms:
            warnings.append(
                f"{len(result.dropped_terms)} AI-suggested term(s) were discarded because they do not appear in the CV."
            )
        if not result.skills:
            warnings.append("No skills were detected in this CV.")
        return profile, warnings

    async def list_own(self, user: User) -> list[tuple[CvProfile, str | None]]:
        """(profile, original file name) for the owner's profiles."""
        names = {f.id: f.original_name for f in await self.file_service.list_own(user, "cv")}
        return [(p, names.get(p.file_id)) for p in await self.profiles.list_by_owner(user.id)]  # type: ignore[arg-type]

    async def get_owned(self, user: User, profile_id: str) -> CvProfile:
        profile = await self.profiles.get_by_id(profile_id)
        if profile is None or profile.owner_id != user.id:
            raise NotFoundError("Profile not found")
        return profile

    async def get_accessible(self, user: User, profile_id: str) -> CvProfile:
        """Owner, or a recruiter whose job this applicant applied to."""
        profile = await self.profiles.get_by_id(profile_id)
        if profile is None:
            raise NotFoundError("Profile not found")
        if profile.owner_id == user.id:
            return profile
        if user.role == "recruiter" and profile.source == "applicant":
            job_ids = await self.jobs.ids({"created_by": ObjectId(user.id)})
            if job_ids and await self.applications.exists_for_profile_in_jobs(profile.id, job_ids):  # type: ignore[arg-type]
                return profile
        raise NotFoundError("Profile not found")
