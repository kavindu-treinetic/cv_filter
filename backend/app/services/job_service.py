import asyncio
import math

from app.ai.extraction import JdExtractor
from app.ai.normalizer import SkillNormalizer
from app.ai.taxonomy import Taxonomy
from app.core.exceptions import NotFoundError, UnprocessableDocumentError, ValidationFailedError
from app.dtos.job_dto import CreateJobRequest, UpdateJobRequest, UpdateRequirementsRequest
from app.entities.base import utcnow
from app.entities.job import DEFAULT_WEIGHT, Job, JobVisibility, Requirement
from app.entities.user import User
from app.parsers.factory import extract_text
from app.repositories.job_repository import JobRepository
from app.services.file_service import FileService

MIN_JD_CHARS = 30


class JobService:
    def __init__(self, jobs: JobRepository, file_service: FileService, extractor: JdExtractor, taxonomy: Taxonomy) -> None:
        self.jobs = jobs
        self.file_service = file_service
        self.extractor = extractor
        self.normalizer = SkillNormalizer(taxonomy)

    async def _jd_text_from_file(self, user: User, file_id: str) -> str:
        f = await self.file_service.get_owned(user, file_id)
        if f.kind != "jd":
            raise ValidationFailedError("This file was uploaded as a CV, not a job description", code="NOT_A_JD")
        text = await asyncio.to_thread(extract_text, str(self.file_service.path_of(f)), f.extension)
        if len(text.strip()) < MIN_JD_CHARS:
            raise UnprocessableDocumentError("No readable text found in the job description", code="NO_TEXT_LAYER")
        return text.strip()[:15_000]

    async def create(self, user: User, req: CreateJobRequest, visibility: JobVisibility) -> tuple[Job, bool, list[str]]:
        """Returns (job, degraded, warnings)."""
        description = req.description or await self._jd_text_from_file(user, req.jd_file_id)  # type: ignore[arg-type]
        result = await self.extractor.extract(description)
        warnings: list[str] = []
        if result.degraded:
            warnings.append("AI extraction unavailable: requirements were detected from the built-in skill list only.")
        if not result.requirements:
            warnings.append("No skill requirements were detected; edit the requirements manually.")
        job = Job(
            created_by=user.id,  # type: ignore[arg-type]
            visibility=visibility,
            title=req.title or result.title or "Untitled role",
            company=req.company if req.company else (user.company_name if visibility == "public" else None),
            location=req.location,
            employment_type=req.employment_type,
            description=description,
            seniority=result.seniority,  # type: ignore[arg-type]
            min_total_years=result.min_total_years,
            requirements=result.requirements,
            requirement_keys=[r.key for r in result.requirements],
            status=req.status,
        )
        return await self.jobs.insert(job), result.degraded, warnings

    async def get_visible(self, user: User, job_id: str) -> Job:
        job = await self.jobs.get_by_id(job_id)
        if job is None or (job.visibility == "private" and job.created_by != user.id):
            raise NotFoundError("Job not found")
        return job

    async def get_owned(self, user: User, job_id: str) -> Job:
        job = await self.jobs.get_by_id(job_id)
        if job is None or job.created_by != user.id:
            raise NotFoundError("Job not found")
        return job

    async def list_public(self, q: str | None, page: int, size: int) -> tuple[list[Job], int]:
        return await self.jobs.list_public(q, skip=(page - 1) * size, limit=size)

    async def list_own(self, user: User) -> list[Job]:
        return await self.jobs.list_by_creator(user.id, visibility="public")  # type: ignore[arg-type]

    async def update(self, user: User, job_id: str, req: UpdateJobRequest) -> Job:
        await self.get_owned(user, job_id)
        fields = req.model_dump(exclude_unset=True)
        if not fields:
            raise ValidationFailedError("Nothing to update")
        fields["updated_at"] = utcnow()
        return await self.jobs.update_fields(job_id, fields)  # type: ignore[return-value]

    async def update_requirements(self, user: User, job_id: str, req: UpdateRequirementsRequest) -> Job:
        job = await self.get_owned(user, job_id)
        requirements: dict[str, Requirement] = {}
        for item in req.requirements:
            norm = self.normalizer.normalize(item.name)
            if norm is None:
                raise ValidationFailedError(f"'{item.name}' does not look like a skill name", code="INVALID_SKILL")
            weight = item.weight if item.weight is not None else DEFAULT_WEIGHT[item.importance]
            if not math.isfinite(weight):
                raise ValidationFailedError("Invalid weight")
            requirements[norm.key] = Requirement(
                key=norm.key, name=norm.name if norm.known else item.name.strip(), category=norm.category,
                importance=item.importance, min_years=item.min_years, weight=weight,
            )
        items = list(requirements.values())
        return await self.jobs.update_fields(  # type: ignore[return-value]
            job_id,
            {
                "requirements": [r.model_dump() for r in items],
                "requirement_keys": [r.key for r in items],
                "version": job.version + 1,  # invalidates cached match_results
                "updated_at": utcnow(),
            },
        )
