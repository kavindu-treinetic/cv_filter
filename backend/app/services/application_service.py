from dataclasses import dataclass

from pymongo.errors import DuplicateKeyError

from app.core.exceptions import ConflictError, NotFoundError, ValidationFailedError
from app.entities.application import Application, ApplicationStatus
from app.entities.cv_profile import CvProfile
from app.entities.job import Job
from app.entities.match_result import MatchResult
from app.entities.user import User
from app.repositories.application_repository import ApplicationRepository
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.job_repository import JobRepository
from app.repositories.user_repository import UserRepository
from app.services.job_service import JobService
from app.services.matching_service import MatchingService
from app.services.profile_service import ProfileService


@dataclass
class JobApplicationView:
    application: Application
    profile: CvProfile | None
    applicant: User | None
    match: MatchResult | None


class ApplicationService:
    def __init__(self, applications: ApplicationRepository, jobs: JobRepository, profiles: CvProfileRepository,
                 users: UserRepository, job_service: JobService, profile_service: ProfileService,
                 matching: MatchingService) -> None:
        self.applications = applications
        self.jobs = jobs
        self.profiles = profiles
        self.users = users
        self.job_service = job_service
        self.profile_service = profile_service
        self.matching = matching

    async def apply(self, user: User, job_id: str, profile_id: str) -> tuple[Application, Job]:
        job = await self.job_service.get_visible(user, job_id)
        if job.visibility != "public" or job.status != "open":
            raise ValidationFailedError("This job is not open for applications", code="JOB_CLOSED")
        profile = await self.profile_service.get_owned(user, profile_id)
        if await self.applications.find_by_job_and_applicant(job.id, user.id):  # type: ignore[arg-type]
            raise ConflictError("You have already applied to this job", code="ALREADY_APPLIED")
        try:
            application = await self.applications.insert(
                Application(job_id=job.id, applicant_id=user.id, profile_id=profile.id)  # type: ignore[arg-type]
            )
        except DuplicateKeyError as exc:
            raise ConflictError("You have already applied to this job", code="ALREADY_APPLIED") from exc
        await self.matching.get_or_compute(profile, job)  # so the recruiter sees a score immediately
        return application, job

    async def list_mine(self, user: User) -> list[tuple[Application, Job]]:
        result = []
        for application in await self.applications.list_by_applicant(user.id):  # type: ignore[arg-type]
            job = await self.jobs.get_by_id(application.job_id)
            if job:
                result.append((application, job))
        return result

    async def list_for_job(self, user: User, job_id: str) -> list[JobApplicationView]:
        job = await self.job_service.get_owned(user, job_id)
        views = []
        for application in await self.applications.list_by_job(job.id):  # type: ignore[arg-type]
            profile = await self.profiles.get_by_id(application.profile_id)
            applicant = await self.users.get_by_id(application.applicant_id)
            match = await self.matching.get_or_compute(profile, job) if profile else None
            views.append(JobApplicationView(application=application, profile=profile, applicant=applicant, match=match))
        views.sort(key=lambda v: v.match.score if v.match else -1, reverse=True)
        return views

    async def update_status(self, user: User, application_id: str, status: ApplicationStatus) -> Application:
        application = await self.applications.get_by_id(application_id)
        if application is None:
            raise NotFoundError("Application not found")
        await self.job_service.get_owned(user, application.job_id)  # recruiter must own the job
        return await self.applications.update_fields(application_id, {"status": status})  # type: ignore[return-value]
