from pymongo import ReturnDocument

from app.entities.match_result import MatchResult
from app.repositories.base_repository import BaseRepository, to_mongo, to_object_id, to_object_ids


class MatchResultRepository(BaseRepository[MatchResult]):
    collection_name = "match_results"
    entity_cls = MatchResult

    async def find_pair(self, profile_id: str, job_id: str) -> MatchResult | None:
        return await self.find_one({"profile_id": to_object_id(profile_id), "job_id": to_object_id(job_id)})

    async def upsert(self, match: MatchResult) -> MatchResult:
        doc = self._to_doc(match)
        doc.pop("_id", None)
        saved = await self.collection.find_one_and_update(
            {"profile_id": doc["profile_id"], "job_id": doc["job_id"]},
            {"$set": doc},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return self._to_entity(saved)  # type: ignore[return-value]

    async def set_explanation(self, match_id: str, explanation: str) -> None:
        await self.collection.update_one({"_id": to_object_id(match_id)}, {"$set": {"explanation": explanation}})

    async def top_for_profile(self, profile_id: str, limit: int) -> list[MatchResult]:
        return await self.find_many(
            {"profile_id": to_object_id(profile_id), "score": {"$gt": 0}},
            sort=[("score", -1), ("must_have_coverage", -1), ("experience_fit", -1)],
            limit=limit,
        )

    async def ranking_for_job(self, job_id: str, profile_ids: list[str]) -> list[MatchResult]:
        """Recruiter comparison, read from stored results (docs/DATABASE.md §4)."""
        pipeline = [
            {"$match": to_mongo({"job_id": job_id}) | {"profile_id": {"$in": to_object_ids(profile_ids)}}},
            {"$sort": {"score": -1, "must_have_coverage": -1, "experience_fit": -1}},
        ]
        cursor = await self.collection.aggregate(pipeline)
        return [self._to_entity(doc) async for doc in cursor]  # type: ignore[misc]

    async def ids_by_profile_ids(self, profile_ids: list[str]) -> list[str]:
        return await self.ids({"profile_id": {"$in": to_object_ids(profile_ids)}})
