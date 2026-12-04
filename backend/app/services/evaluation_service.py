"""Recruiter multi-CV evaluation.

start() validates and stores a queued run; run() executes in the background:
  extract each new CV one at a time (the LLM server is single-slot) -> score -> rank (read from
  match_results) -> one LLM call compares the top 3 (anonymous, shuffled) -> fallback = top scorer.
"""

import logging
import random
from dataclasses import dataclass

from app.ai import fallback
from app.ai.grounding import foreign_skills
from app.ai.llm_gateway import LLMGateway
from app.ai.llm_schemas import LlmCandidateDecision
from app.ai.prompts import evaluation as prompt
from app.ai.taxonomy import Taxonomy
from app.core.exceptions import DomainError, LLMUnavailableError, NotFoundError, ValidationFailedError
from app.dtos.match_dto import skill_names
from app.entities.base import utcnow
from app.entities.cv_profile import CvProfile
from app.entities.evaluation import Evaluation, Progress, RankingEntry, Recommendation
from app.entities.job import Job
from app.entities.match_result import MatchResult
from app.entities.user import User
from app.repositories.application_repository import ApplicationRepository
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.match_result_repository import MatchResultRepository
from app.services.job_service import JobService
from app.services.matching_service import MatchingService
from app.services.profile_service import ProfileService

logger = logging.getLogger(__name__)

COMPARE_TOP = 3
MAX_CANDIDATES = 30


@dataclass
class EvaluationBundle:
    evaluation: Evaluation
    job: Job
    profiles: dict[str, CvProfile]
    ranking: list[MatchResult]  # sorted, read from match_results


class EvaluationService:
    def __init__(self, evaluations: EvaluationRepository, applications: ApplicationRepository,
                 profiles: CvProfileRepository, matches: MatchResultRepository, profile_service: ProfileService,
                 job_service: JobService, matching: MatchingService, llm: LLMGateway, taxonomy: Taxonomy) -> None:
        self.evaluations = evaluations
        self.applications = applications
        self.profiles = profiles
        self.matches = matches
        self.profile_service = profile_service
        self.job_service = job_service
        self.matching = matching
        self.llm = llm
        self.taxonomy = taxonomy

    # --- start ---------------------------------------------------------------
    async def start(self, user: User, job_id: str, file_ids: list[str], profile_ids: list[str],
                    include_applicants: bool) -> tuple[Evaluation, list[str], list[str]]:
        """Validate access and create a queued evaluation. Returns (evaluation, file_ids, profile_ids)."""
        job = await self.job_service.get_owned(user, job_id)
        file_ids = list(dict.fromkeys(file_ids))
        for fid in file_ids:
            f = await self.profile_service.file_service.get_owned(user, fid)
            if f.kind != "cv":
                raise ValidationFailedError(f"File {fid} is not a CV", code="NOT_A_CV")

        wanted = list(dict.fromkeys(profile_ids))
        if include_applicants:
            wanted += [a.profile_id for a in await self.applications.list_by_job(job.id)]  # type: ignore[arg-type]
        wanted = list(dict.fromkeys(wanted))
        for pid in wanted:
            await self.profile_service.get_accessible(user, pid)  # raises NotFound if not allowed

        if not file_ids and not wanted:
            raise ValidationFailedError("No candidates to evaluate (this job has no applicants yet)",
                                        code="NO_CANDIDATES")
        if len(file_ids) + len(wanted) > MAX_CANDIDATES:
            raise ValidationFailedError(f"At most {MAX_CANDIDATES} candidates per evaluation")

        evaluation = await self.evaluations.insert(Evaluation(
            job_id=job.id, recruiter_id=user.id, job_version=job.version,  # type: ignore[arg-type]
            profile_ids=wanted, status="queued", progress=Progress(done=0, total=len(file_ids) + len(wanted)),
        ))
        return evaluation, file_ids, wanted

    # --- background run ------------------------------------------------------
    async def run(self, evaluation_id: str, user: User, file_ids: list[str], profile_ids: list[str]) -> None:
        try:
            await self._run(evaluation_id, user, file_ids, profile_ids)
        except Exception as exc:  # noqa: BLE001 - a background task must record, not raise
            logger.exception("Evaluation %s failed", evaluation_id)
            await self.evaluations.update_fields(evaluation_id, {
                "status": "failed", "error": str(exc)[:300], "finished_at": utcnow()})

    async def _run(self, evaluation_id: str, user: User, file_ids: list[str], profile_ids: list[str]) -> None:
        evaluation = await self.evaluations.get_by_id(evaluation_id)
        if evaluation is None:
            return
        job = await self.job_service.get_owned(user, evaluation.job_id)
        await self.evaluations.update_fields(evaluation_id, {"status": "running"})

        total = len(file_ids) + len(profile_ids)
        done = len(profile_ids)  # already extracted
        all_ids = list(profile_ids)
        warnings: list[str] = []
        degraded = False
        await self.evaluations.set_progress(evaluation_id, done, total)
        for fid in file_ids:
            try:
                profile, profile_warnings = await self.profile_service.create_from_file(user, fid)
                if profile.id not in all_ids:
                    all_ids.append(profile.id)  # type: ignore[arg-type]
                degraded = degraded or profile.status == "degraded"
            except DomainError as exc:
                warnings.append(f"A CV could not be processed ({exc.message})")
            done += 1
            await self.evaluations.set_progress(evaluation_id, done, total)

        profiles = {p.id: p for p in await self.profiles.list_by_ids(all_ids)}
        for profile in profiles.values():
            await self.matching.get_or_compute(profile, job)
        ranking = await self.matches.ranking_for_job(job.id, list(profiles))  # type: ignore[arg-type]

        recommendation = None
        if ranking:
            recommendation, llm_degraded = await self._decide(job, ranking[:COMPARE_TOP], profiles)
            degraded = degraded or llm_degraded
            if llm_degraded:
                warnings.append("AI comparison unavailable: the recommendation is the top-scoring candidate.")

        await self.evaluations.update_fields(evaluation_id, {
            "status": "done",
            "profile_ids": list(profiles),
            "ranking": [RankingEntry(profile_id=m.profile_id, match_id=m.id, rank=i + 1, score=m.score).model_dump()  # type: ignore[arg-type]
                        for i, m in enumerate(ranking)],
            "recommendation": recommendation.model_dump() if recommendation else None,
            "degraded": degraded,
            "warnings": warnings,
            "finished_at": utcnow(),
        })

    async def _decide(self, job: Job, top: list[MatchResult], profiles: dict[str, CvProfile]) -> tuple[Recommendation, bool]:
        best = top[0]
        if len(top) == 1:
            return self._fallback_decision(job, top, profiles), False

        shuffled = top[:]
        random.shuffle(shuffled)  # mitigate position bias
        refs = {f"C{i + 1}": m for i, m in enumerate(shuffled)}
        candidates = []
        allowed = set(job.requirement_keys)
        for key in job.requirement_keys:
            allowed |= self.taxonomy.related(key)
        for ref, m in refs.items():
            profile = profiles[m.profile_id]
            allowed |= set(profile.skill_keys)
            candidates.append({
                "ref": ref, "score": m.score, "must_have_coverage": m.must_have_coverage,
                "experience_fit": m.experience_fit, "total_years_experience": profile.total_years_experience,
                "matched_skills": skill_names(m, job, {"match"}),
                "partially_matched_skills": skill_names(m, job, {"partial"}),
                "missing_skills": skill_names(m, job, {"missing"}),
                "other_cv_skills": [s.name for s in profile.skills if s.key not in job.requirement_keys][:15],
            })
        must = [r.name for r in job.requirements if r.importance == "must_have"]

        def check(out: LlmCandidateDecision) -> list[str]:
            problems = []
            if out.recommended_ref not in refs:
                problems.append(f"recommended_ref must be one of {sorted(refs)}")
            if out.runner_up_ref is not None and (out.runner_up_ref not in refs or out.runner_up_ref == out.recommended_ref):
                problems.append("runner_up_ref must be a different ref from the list, or null")
            extra = foreign_skills(" ".join([out.reasoning, *out.risks, *out.interview_questions]), allowed, self.taxonomy)
            if extra:
                problems.append(f"do not mention skills that are not in the data: {extra}")
            return problems

        try:
            out = await self.llm.generate(task="candidate_decision", system=prompt.SYSTEM,
                                          user=prompt.build_user(job.title, must, candidates),
                                          schema=LlmCandidateDecision, temperature=0.2, check=check)
        except LLMUnavailableError as exc:
            logger.warning("Candidate decision degraded: %s", exc)
            return self._fallback_decision(job, top, profiles), True

        chosen = refs[out.recommended_ref]
        runner = refs.get(out.runner_up_ref) if out.runner_up_ref else None
        if runner is None:
            runner = next((m for m in top if m.profile_id != chosen.profile_id), None)
        # the model sees only refs, so translate them back in the text
        label_of = {ref: profiles[m.profile_id].label for ref, m in refs.items()}

        def relabel(text: str) -> str:
            for ref in sorted(label_of, key=len, reverse=True):
                text = text.replace(ref, label_of[ref])
            return text

        if chosen.profile_id != best.profile_id:
            logger.info("LLM recommended a non-top-scoring candidate for job %s", job.id)
        return Recommendation(
            profile_id=chosen.profile_id, runner_up_id=runner.profile_id if runner else None,
            reasoning=relabel(out.reasoning), risks=[relabel(r) for r in out.risks][:5],
            interview_questions=[relabel(q) for q in out.interview_questions][:6],
        ), False

    def _fallback_decision(self, job: Job, top: list[MatchResult], profiles: dict[str, CvProfile]) -> Recommendation:
        best = top[0]
        runner = top[1] if len(top) > 1 else None
        missing_must = [job.requirement_by_key(i.requirement_key).name for i in best.items  # type: ignore[union-attr]
                        if i.status != "match" and job.requirement_by_key(i.requirement_key)
                        and job.requirement_by_key(i.requirement_key).importance == "must_have"]  # type: ignore[union-attr]
        content = fallback.candidate_decision(
            profiles[best.profile_id].label, best.score, best.must_have_coverage,
            (profiles[runner.profile_id].label, runner.score) if runner else None,
            missing_must, skill_names(best, job, {"match"}),
        )
        return Recommendation(profile_id=best.profile_id, runner_up_id=runner.profile_id if runner else None, **content)

    # --- read ------------------------------------------------------------------
    async def get(self, user: User, evaluation_id: str) -> EvaluationBundle:
        evaluation = await self.evaluations.get_by_id(evaluation_id)
        if evaluation is None or evaluation.recruiter_id != user.id:
            raise NotFoundError("Evaluation not found")
        job = await self.job_service.get_owned(user, evaluation.job_id)
        profiles = {p.id: p for p in await self.profiles.list_by_ids(evaluation.profile_ids)}
        ranking: list[MatchResult] = []
        if evaluation.status == "done":
            for profile in profiles.values():  # refresh stale results (cheap, no LLM)
                await self.matching.get_or_compute(profile, job)
            ranking = await self.matches.ranking_for_job(job.id, list(profiles))  # type: ignore[arg-type]
        return EvaluationBundle(evaluation=evaluation, job=job, profiles=profiles, ranking=ranking)  # type: ignore[arg-type]

    async def list_for_job(self, user: User, job_id: str) -> list[Evaluation]:
        job = await self.job_service.get_owned(user, job_id)
        return await self.evaluations.list_by_job(job.id)  # type: ignore[arg-type]
