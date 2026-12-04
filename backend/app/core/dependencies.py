"""Dependency wiring: repositories -> services, plus authentication / role guards.

Controllers depend on `get_services` (a per-request factory) and on `require_role(...)`.
"""

from collections.abc import Awaitable, Callable
from functools import cached_property

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pymongo.asynchronous.database import AsyncDatabase

from app.ai.extraction import CvExtractor, JdExtractor
from app.ai.llm_gateway import LLMGateway
from app.ai.taxonomy import Taxonomy
from app.core.config import Settings
from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.security import decode_access_token
from app.db.mongo import Mongo
from app.entities.user import Role, User
from app.repositories.application_repository import ApplicationRepository
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.file_repository import FileRepository
from app.repositories.gap_analysis_repository import GapAnalysisRepository
from app.repositories.job_repository import JobRepository
from app.repositories.llm_call_repository import LlmCallRepository
from app.repositories.match_result_repository import MatchResultRepository
from app.repositories.roadmap_repository import RoadmapRepository
from app.repositories.user_repository import UserRepository
from app.services.application_service import ApplicationService
from app.services.auth_service import AuthService
from app.services.evaluation_service import EvaluationService
from app.services.file_service import FileService
from app.services.gap_analysis_service import GapAnalysisService
from app.services.graph_service import GraphService
from app.services.health_service import HealthService
from app.services.job_service import JobService
from app.services.matching_service import MatchingService
from app.services.profile_service import ProfileService
from app.services.recommendation_service import RecommendationService
from app.services.roadmap_service import RoadmapService


class ServiceFactory:
    """Builds services for one request (or one background task). Singletons come from app.state."""

    def __init__(self, mongo: Mongo, llm: LLMGateway, taxonomy: Taxonomy, settings: Settings) -> None:
        self.mongo = mongo
        self.db: AsyncDatabase = mongo.db
        self.llm = llm
        self.taxonomy = taxonomy
        self.settings = settings

    # --- repositories -------------------------------------------------------
    @cached_property
    def user_repo(self) -> UserRepository: return UserRepository(self.db)
    @cached_property
    def file_repo(self) -> FileRepository: return FileRepository(self.db)
    @cached_property
    def profile_repo(self) -> CvProfileRepository: return CvProfileRepository(self.db)
    @cached_property
    def job_repo(self) -> JobRepository: return JobRepository(self.db)
    @cached_property
    def match_repo(self) -> MatchResultRepository: return MatchResultRepository(self.db)
    @cached_property
    def gap_repo(self) -> GapAnalysisRepository: return GapAnalysisRepository(self.db)
    @cached_property
    def roadmap_repo(self) -> RoadmapRepository: return RoadmapRepository(self.db)
    @cached_property
    def evaluation_repo(self) -> EvaluationRepository: return EvaluationRepository(self.db)
    @cached_property
    def application_repo(self) -> ApplicationRepository: return ApplicationRepository(self.db)
    @cached_property
    def llm_call_repo(self) -> LlmCallRepository: return LlmCallRepository(self.db)

    # --- services -----------------------------------------------------------
    @cached_property
    def auth(self) -> AuthService:
        return AuthService(self.user_repo, self.settings)

    @cached_property
    def files(self) -> FileService:
        return FileService(self.file_repo, self.profile_repo, self.match_repo, self.gap_repo, self.roadmap_repo,
                           self.application_repo, self.settings)

    @cached_property
    def profiles(self) -> ProfileService:
        return ProfileService(self.files, self.profile_repo, self.application_repo, self.job_repo,
                              CvExtractor(self.llm, self.taxonomy, self.settings), self.settings)

    @cached_property
    def jobs(self) -> JobService:
        return JobService(self.job_repo, self.files, JdExtractor(self.llm, self.taxonomy, self.settings), self.taxonomy)

    @cached_property
    def matching(self) -> MatchingService:
        return MatchingService(self.match_repo, self.taxonomy)

    @cached_property
    def gap_analyses(self) -> GapAnalysisService:
        return GapAnalysisService(self.gap_repo, self.match_repo, self.profile_repo, self.job_repo, self.profiles,
                                  self.jobs, self.matching, self.llm, self.taxonomy)

    @cached_property
    def roadmaps(self) -> RoadmapService:
        return RoadmapService(self.roadmap_repo, self.job_repo, self.gap_analyses, self.llm)

    @cached_property
    def recommendations(self) -> RecommendationService:
        return RecommendationService(self.profiles, self.job_repo, self.match_repo, self.matching, self.llm,
                                     self.taxonomy)

    @cached_property
    def evaluations(self) -> EvaluationService:
        return EvaluationService(self.evaluation_repo, self.application_repo, self.profile_repo, self.match_repo,
                                 self.profiles, self.jobs, self.matching, self.llm, self.taxonomy)

    @cached_property
    def graph(self) -> GraphService:
        return GraphService(self.jobs, self.evaluation_repo, self.application_repo, self.profile_repo,
                            self.matching, self.taxonomy)

    @cached_property
    def applications(self) -> ApplicationService:
        return ApplicationService(self.application_repo, self.job_repo, self.profile_repo, self.user_repo,
                                  self.jobs, self.profiles, self.matching)

    @cached_property
    def health(self) -> HealthService:
        return HealthService(self.mongo, self.llm, self.llm_call_repo)


def build_services(app_state) -> ServiceFactory:
    return ServiceFactory(app_state.mongo, app_state.llm, app_state.taxonomy, app_state.settings)


def get_services(request: Request) -> ServiceFactory:
    return build_services(request.app.state)


_bearer = HTTPBearer(auto_error=False, description="JWT from POST /api/auth/login or /api/auth/signup")


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    services: ServiceFactory = Depends(get_services),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise UnauthorizedError("Authentication required", code="NOT_AUTHENTICATED")
    payload = decode_access_token(services.settings, credentials.credentials)
    user = await services.user_repo.get_by_id(payload.get("sub"))
    if user is None:
        raise UnauthorizedError("User no longer exists", code="INVALID_TOKEN")
    return user


def require_role(role: Role) -> Callable[..., Awaitable[User]]:
    async def _guard(user: User = Depends(get_current_user)) -> User:
        if user.role != role:
            raise ForbiddenError(f"This endpoint is only available to {role}s", code="WRONG_ROLE")
        return user

    return _guard


require_applicant = require_role("applicant")
require_recruiter = require_role("recruiter")
