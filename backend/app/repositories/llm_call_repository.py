from datetime import timedelta

from app.entities.base import utcnow
from app.entities.llm_call import LlmCall
from app.repositories.base_repository import BaseRepository


class LlmCallRepository(BaseRepository[LlmCall]):
    collection_name = "llm_calls"
    entity_cls = LlmCall

    async def stats_since(self, minutes: int = 60) -> dict[str, int]:
        since = utcnow() - timedelta(minutes=minutes)
        cursor = await self.collection.aggregate(
            [{"$match": {"created_at": {"$gte": since}}}, {"$group": {"_id": "$outcome", "n": {"$sum": 1}}}]
        )
        return {doc["_id"]: doc["n"] async for doc in cursor}

    async def latency_p50_ms(self, minutes: int = 60) -> int | None:
        since = utcnow() - timedelta(minutes=minutes)
        latencies = sorted([doc["latency_ms"] async for doc in self.collection.find(
            {"created_at": {"$gte": since}, "outcome": {"$in": ["ok", "recovered"]}}, {"latency_ms": 1})])
        return latencies[len(latencies) // 2] if latencies else None
