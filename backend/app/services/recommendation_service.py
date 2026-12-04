"""CV -> suitable jobs.

retrieve (Mongo multikey index on requirement_keys, text search fallback on job titles)
  -> deterministic score per job (match_results, cached)
  -> top N
  -> LLM "why it fits" for the top 5 only, cached in match_results.explanation
"""

import logging
from dataclasses import dataclass

from app.ai import fallback
from app.ai.grounding import foreign_skills
from app.ai.llm_gateway import LLMGateway
from app.ai.llm_schemas import LlmJobFits
from app.ai.prompts import recommendation as prompt
from app.ai.taxonomy import Taxonomy
from app.core.exceptions import LLMUnavailableError
from app.dtos.match_dto import skill_names
from app.entities.job import Job
from app.entities.match_result import MatchResult
from app.entities.user import User
from app.repositories.job_repository import JobRepository
from app.repositories.match_result_repository import MatchResultRepository
from app.services.matching_service import MatchingService
from app.services.profile_service import ProfileService

logger = logging.getLogger(__name__)

EXPLAIN_TOP = 5


@dataclass
class Recommendation:
    job: Job
    match: MatchResult
    explanation: str | None


class RecommendationService:
    def __init__(self, profile_service: ProfileService, jobs: JobRepository, matches: MatchResultRepository,
                 matching: MatchingService, llm: LLMGateway, taxonomy: Taxonomy) -> None:
        self.profile_service = profile_service
        self.jobs = jobs
        self.matches = matches
        self.matching = matching
        self.llm = llm
        self.taxonomy = taxonomy

    async def recommend(self, user: User, profile_id: str, limit: int) -> tuple[list[Recommendation], bool, list[str]]:
        profile = await self.profile_service.get_owned(user, profile_id)

        candidates: dict[str, Job] = {j.id: j for j in await self.jobs.find_open_by_skills(profile.skill_keys)}  # type: ignore[misc]
        if len(candidates) < limit and profile.job_titles:
            for job in await self.jobs.search_open_by_text(" ".join(profile.job_titles)):
                candidates.setdefault(job.id, job)  # type: ignore[arg-type]

        scored: list[tuple[Job, MatchResult]] = []
        for job in candidates.values():
            match = await self.matching.get_or_compute(profile, job)
            if any(item.status != "missing" for item in match.items):  # at least one real skill overlap
                scored.append((job, match))
        scored.sort(key=lambda jm: (jm[1].score, jm[1].must_have_coverage, jm[1].experience_fit), reverse=True)
        top = scored[:limit]

        warnings: list[str] = []
        if not top:
            warnings.append("No open jobs share skills with this CV yet.")
        degraded, explanations = await self._explain(top[:EXPLAIN_TOP], set(profile.skill_keys))
        if degraded:
            warnings.append("AI explanations unavailable: showing standard explanations.")
        return [Recommendation(job=j, match=m, explanation=explanations.get(m.id) or m.explanation)  # type: ignore[arg-type]
                for j, m in top], degraded, warnings

    async def _explain(self, pairs: list[tuple[Job, MatchResult]], profile_keys: set[str]) -> tuple[bool, dict[str, str]]:
        todo = [(j, m) for j, m in pairs if not m.explanation]
        if not todo:
            return False, {}
        refs = {f"J{i + 1}": (j, m) for i, (j, m) in enumerate(todo)}
        payload = []
        allowed = set(profile_keys)
        for ref, (job, match) in refs.items():
            allowed |= set(job.requirement_keys)
            payload.append({
                "job_ref": ref, "title": job.title, "score": match.score,
                "matched_skills": skill_names(match, job, {"match"}),
                "partially_matched_skills": skill_names(match, job, {"partial"}),
                "missing_skills": skill_names(match, job, {"missing"}),
            })

        def check(out: LlmJobFits) -> list[str]:
            problems = []
            if {i.job_ref for i in out.items} != set(refs):
                problems.append(f"return exactly one item per job_ref: {sorted(refs)}")
            extra = foreign_skills(" ".join(i.explanation for i in out.items), allowed, self.taxonomy)
            if extra:
                problems.append(f"do not mention skills that are not in the data: {extra}")
            return problems

        try:
            out = await self.llm.generate(task="job_recommendation", system=prompt.SYSTEM,
                                          user=prompt.build_user(payload), schema=LlmJobFits,
                                          temperature=0.3, check=check)
        except LLMUnavailableError as exc:
            logger.warning("Recommendation explanations degraded: %s", exc)
            texts = {}
            for job, match in todo:
                texts[match.id] = fallback.job_fit(skill_names(match, job, {"match"}),
                                                   skill_names(match, job, {"missing"}), len(match.items))
            return True, texts  # type: ignore[return-value]

        texts = {}
        for item in out.items:
            _, match = refs[item.job_ref]
            texts[match.id] = item.explanation
            await self.matches.set_explanation(match.id, item.explanation)  # type: ignore[arg-type]
        return False, texts  # type: ignore[return-value]
