import logging

from app.ai import fallback
from app.ai.grounding import foreign_skills
from app.ai.llm_gateway import LLMGateway
from app.ai.llm_schemas import LlmGapExplanations
from app.ai.prompts import gap_analysis as prompt
from app.ai.taxonomy import Taxonomy
from app.core.exceptions import LLMUnavailableError, NotFoundError
from app.dtos.gap_dto import CreateGapAnalysisRequest, GapAnalysisBundle
from app.dtos.job_dto import CreateJobRequest
from app.entities.cv_profile import CvProfile
from app.entities.gap_analysis import GapAnalysis, GapExplanation
from app.entities.job import Job
from app.entities.match_result import MatchResult
from app.entities.user import User
from app.repositories.base_repository import to_object_id
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.gap_analysis_repository import GapAnalysisRepository
from app.repositories.job_repository import JobRepository
from app.repositories.match_result_repository import MatchResultRepository
from app.services.job_service import JobService
from app.services.matching_service import MatchingService
from app.services.profile_service import ProfileService

logger = logging.getLogger(__name__)


def allowed_skill_keys(job: Job, profile: CvProfile, taxonomy: Taxonomy) -> set[str]:
    """Skills an explanation may mention: the job's, the CV's, and their taxonomy neighbours."""
    allowed = set(job.requirement_keys) | set(profile.skill_keys)
    for key in job.requirement_keys:
        allowed |= taxonomy.related(key)
    return allowed


class GapAnalysisService:
    def __init__(
        self,
        gaps: GapAnalysisRepository,
        matches: MatchResultRepository,
        profiles: CvProfileRepository,
        jobs: JobRepository,
        profile_service: ProfileService,
        job_service: JobService,
        matching: MatchingService,
        llm: LLMGateway,
        taxonomy: Taxonomy,
    ) -> None:
        self.gaps = gaps
        self.matches = matches
        self.profiles = profiles
        self.jobs = jobs
        self.profile_service = profile_service
        self.job_service = job_service
        self.matching = matching
        self.llm = llm
        self.taxonomy = taxonomy

    async def create(self, user: User, req: CreateGapAnalysisRequest) -> tuple[GapAnalysisBundle, list[str]]:
        profile = await self.profile_service.get_owned(user, req.profile_id)
        warnings: list[str] = []
        if req.job_id:
            job = await self.job_service.get_visible(user, req.job_id)
        else:  # an applicant's own JD becomes a private job (same pipeline, never recommended)
            job, _, job_warnings = await self.job_service.create(
                user, CreateJobRequest(description=req.jd_text, jd_file_id=req.jd_file_id), visibility="private"
            )
            warnings += job_warnings

        match = await self.matching.get_or_compute(profile, job)

        # reuse an existing LLM explanation for an unchanged match
        cached = await self.gaps.find_many(
            {"match_id": to_object_id(match.id), "applicant_id": to_object_id(user.id), "degraded": False},
            sort=[("created_at", -1)], limit=1,
        )
        if cached and cached[0].created_at >= match.computed_at:
            return GapAnalysisBundle(gap=cached[0], match=match, job=job, profile=profile), warnings

        summary, explanations, degraded = await self._explain(profile, job, match)
        if degraded:
            warnings.append("AI explanations unavailable: showing standard explanations.")
        gap = await self.gaps.insert(
            GapAnalysis(applicant_id=user.id, match_id=match.id, summary=summary,  # type: ignore[arg-type]
                        explanations=explanations, degraded=degraded)
        )
        return GapAnalysisBundle(gap=gap, match=match, job=job, profile=profile), warnings

    async def _explain(self, profile: CvProfile, job: Job, match: MatchResult) -> tuple[str, list[GapExplanation], bool]:
        items = []
        for item in match.items:
            req = job.requirement_by_key(item.requirement_key)
            skill = profile.skill_by_key(item.cv_skill_key) if item.cv_skill_key else None
            items.append({
                "requirement_key": item.requirement_key,
                "requirement": req.name if req else item.requirement_key,
                "importance": req.importance if req else "nice_to_have",
                "required_years": req.min_years if req else None,
                "status": item.status,
                "reason": item.reason_code,
                "applicant_skill": skill.name if skill else None,
                "applicant_evidence": skill.evidence if skill else None,
                "applicant_years": skill.years if skill else None,
            })
        expected = {i["requirement_key"] for i in items}
        allowed = allowed_skill_keys(job, profile, self.taxonomy)

        def check(out: LlmGapExplanations) -> list[str]:
            problems = []
            got = {e.requirement_key for e in out.explanations}
            if got != expected:
                problems.append(f"explanations must cover exactly these requirement_keys: {sorted(expected)}")
            texts = " ".join([out.summary] + [e.text for e in out.explanations])
            extra = foreign_skills(texts, allowed, self.taxonomy)
            if extra:
                problems.append(f"do not mention skills that are not in the data: {extra}")
            return problems

        if items:
            try:
                out = await self.llm.generate(
                    task="gap_analysis", system=prompt.SYSTEM,
                    user=prompt.build_user(job.title, match.score, items),
                    schema=LlmGapExplanations, temperature=0.3, check=check,
                )
                return out.summary, [GapExplanation(requirement_key=e.requirement_key, text=e.text)
                                     for e in out.explanations], False
            except LLMUnavailableError as exc:
                logger.warning("Gap explanations degraded: %s", exc)

        explanations = []
        for item in match.items:
            req = job.requirement_by_key(item.requirement_key)
            if req is None:
                continue
            skill = profile.skill_by_key(item.cv_skill_key) if item.cv_skill_key else None
            explanations.append(GapExplanation(
                requirement_key=item.requirement_key,
                text=fallback.gap_explanation(item, req, skill.name if skill else None, skill.evidence if skill else None),
            ))
        return fallback.gap_summary(match, job.title, len(match.items)), explanations, bool(items)

    async def get(self, user: User, gap_id: str) -> GapAnalysisBundle:
        gap = await self.gaps.get_by_id(gap_id)
        if gap is None or gap.applicant_id != user.id:
            raise NotFoundError("Gap analysis not found")
        match = await self.matches.get_by_id(gap.match_id)
        if match is None:
            raise NotFoundError("Gap analysis not found")
        job = await self.jobs.get_by_id(match.job_id)
        if job is None:
            raise NotFoundError("Job not found")
        profile = await self.profiles.get_by_id(match.profile_id)
        return GapAnalysisBundle(gap=gap, match=match, job=job, profile=profile)

    async def list_own(self, user: User) -> list[GapAnalysisBundle]:
        bundles = []
        for gap in await self.gaps.list_by_applicant(user.id):  # type: ignore[arg-type]
            match = await self.matches.get_by_id(gap.match_id)
            job = await self.jobs.get_by_id(match.job_id) if match else None
            if match and job:
                bundles.append(GapAnalysisBundle(gap=gap, match=match, job=job, profile=None))
        return bundles
