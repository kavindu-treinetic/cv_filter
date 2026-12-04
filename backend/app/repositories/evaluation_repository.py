from app.entities.base import utcnow
from app.entities.evaluation import Evaluation
from app.repositories.base_repository import BaseRepository, to_object_id


class EvaluationRepository(BaseRepository[Evaluation]):
    collection_name = "evaluations"
    entity_cls = Evaluation

    async def list_by_job(self, job_id: str, limit: int = 20) -> list[Evaluation]:
        return await self.find_many({"job_id": to_object_id(job_id)}, sort=[("created_at", -1)], limit=limit)

    async def latest_done_for_job(self, job_id: str) -> Evaluation | None:
        items = await self.find_many(
            {"job_id": to_object_id(job_id), "status": "done"}, sort=[("created_at", -1)], limit=1
        )
        return items[0] if items else None

    async def set_progress(self, evaluation_id: str, done: int, total: int) -> None:
        await self.collection.update_one(
            {"_id": to_object_id(evaluation_id)}, {"$set": {"progress": {"done": done, "total": total}}}
        )

    async def mark_interrupted(self) -> int:
        """Runs at startup: in-process background runs do not survive a restart."""
        result = await self.collection.update_many(
            {"status": {"$in": ["queued", "running"]}},
            {"$set": {"status": "failed", "error": "Interrupted by a server restart", "finished_at": utcnow()}},
        )
        return result.modified_count
