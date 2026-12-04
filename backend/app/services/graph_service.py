"""Skill Knowledge Graph, built on request from stored data (never persisted).

Nodes: job, candidate, skill, domain.   Edges: REQUIRES, HAS_SKILL, BELONGS_TO, RELATED_TO.
"""

from typing import Literal

from app.ai.taxonomy import Taxonomy
from app.core.exceptions import NotFoundError
from app.dtos.graph_dto import GraphEdge, GraphNode, GraphResponse
from app.entities.user import User
from app.repositories.application_repository import ApplicationRepository
from app.repositories.cv_profile_repository import CvProfileRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.services.job_service import JobService
from app.services.matching_service import MatchingService

GraphScope = Literal["relevant", "all"]


class GraphService:
    def __init__(self, job_service: JobService, evaluations: EvaluationRepository, applications: ApplicationRepository,
                 profiles: CvProfileRepository, matching: MatchingService, taxonomy: Taxonomy) -> None:
        self.job_service = job_service
        self.evaluations = evaluations
        self.applications = applications
        self.profiles = profiles
        self.matching = matching
        self.taxonomy = taxonomy

    async def build(self, user: User, job_id: str, evaluation_id: str | None, scope: GraphScope) -> GraphResponse:
        job = await self.job_service.get_owned(user, job_id)

        if evaluation_id:
            evaluation = await self.evaluations.get_by_id(evaluation_id)
            if evaluation is None or evaluation.job_id != job.id or evaluation.recruiter_id != user.id:
                raise NotFoundError("Evaluation not found")
        else:
            evaluation = await self.evaluations.latest_done_for_job(job.id)  # type: ignore[arg-type]
        if evaluation:
            profile_ids = evaluation.profile_ids
        else:
            profile_ids = [a.profile_id for a in await self.applications.list_by_job(job.id)]  # type: ignore[arg-type]
        profiles = await self.profiles.list_by_ids(profile_ids)

        nodes: dict[str, GraphNode] = {}
        edges: list[GraphEdge] = []
        required = set(job.requirement_keys)
        relevant = set(required)
        for key in required:
            relevant |= self.taxonomy.related(key)
        held_by: dict[str, int] = {}
        for p in profiles:
            for key in p.skill_keys:
                held_by[key] = held_by.get(key, 0) + 1

        def skill_node(key: str, name: str, category: str) -> str:
            node_id = f"skill:{key}"
            if node_id not in nodes:
                nodes[node_id] = GraphNode(id=node_id, type="skill", label=name, data={
                    "key": key, "category": category, "required": key in required,
                    "held_by": held_by.get(key, 0), "met": key in required and held_by.get(key, 0) > 0,
                })
                domain_id = f"domain:{category}"
                if domain_id not in nodes:
                    nodes[domain_id] = GraphNode(id=domain_id, type="domain", label=category)
                edges.append(GraphEdge(source=node_id, target=domain_id, type="BELONGS_TO"))
            return node_id

        job_node = f"job:{job.id}"
        nodes[job_node] = GraphNode(id=job_node, type="job", label=job.title, data={"seniority": job.seniority})
        for req in job.requirements:
            sid = skill_node(req.key, req.name, req.category)
            edges.append(GraphEdge(source=job_node, target=sid, type="REQUIRES", data={
                "importance": req.importance, "weight": req.weight, "min_years": req.min_years,
                "met": held_by.get(req.key, 0) > 0,
            }))

        for p in profiles:
            match = await self.matching.get_or_compute(p, job)
            cid = f"candidate:{p.id}"
            nodes[cid] = GraphNode(id=cid, type="candidate", label=p.label, data={
                "profile_id": p.id, "score": match.score, "must_have_coverage": match.must_have_coverage,
                "total_years_experience": p.total_years_experience,
            })
            for skill in p.skills:
                if scope == "relevant" and skill.key not in relevant:
                    continue
                sid = skill_node(skill.key, skill.name, skill.category)
                edges.append(GraphEdge(source=cid, target=sid, type="HAS_SKILL", data={
                    "years": skill.years, "mentions": skill.mentions, "evidence": skill.evidence,
                }))

        skill_keys = {n.data["key"] for n in nodes.values() if n.type == "skill"}
        seen: set[tuple[str, str]] = set()
        for key in skill_keys:
            for other in self.taxonomy.related(key) & skill_keys:
                pair = tuple(sorted((key, other)))
                if pair not in seen:
                    seen.add(pair)  # type: ignore[arg-type]
                    edges.append(GraphEdge(source=f"skill:{pair[0]}", target=f"skill:{pair[1]}", type="RELATED_TO"))

        return GraphResponse(job_id=job.id, evaluation_id=evaluation.id if evaluation else None,  # type: ignore[arg-type]
                             nodes=list(nodes.values()), edges=edges)
