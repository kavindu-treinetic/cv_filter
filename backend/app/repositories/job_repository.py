import re

from app.entities.job import Job
from app.repositories.base_repository import BaseRepository, to_object_id

_PUBLIC_OPEN = {"visibility": "public", "status": "open"}


class JobRepository(BaseRepository[Job]):
    collection_name = "jobs"
    entity_cls = Job

    async def find_open_by_skills(self, skill_keys: list[str], limit: int = 200) -> list[Job]:
        if not skill_keys:
            return []
        return await self.find_many({**_PUBLIC_OPEN, "requirement_keys": {"$in": skill_keys}}, limit=limit)

    async def search_open_by_text(self, text: str, limit: int = 50) -> list[Job]:
        if not text.strip():
            return []
        cursor = (
            self.collection.find({**_PUBLIC_OPEN, "$text": {"$search": text}}, {"score": {"$meta": "textScore"}})
            .sort([("score", {"$meta": "textScore"})])
            .limit(limit)
        )
        return [self._to_entity(doc) async for doc in cursor]  # type: ignore[misc]

    async def list_public(self, q: str | None, skip: int, limit: int) -> tuple[list[Job], int]:
        query: dict = dict(_PUBLIC_OPEN)
        if q and q.strip():
            # case-insensitive substring on title/company/skills (predictable for a search box)
            pattern = {"$regex": re.escape(q.strip()), "$options": "i"}
            query["$or"] = [{"title": pattern}, {"company": pattern}, {"requirements.name": pattern}]
        items = await self.find_many(query, sort=[("created_at", -1)], skip=skip, limit=limit)
        return items, await self.count(query)

    async def list_by_creator(self, user_id: str, visibility: str | None = None) -> list[Job]:
        query: dict = {"created_by": to_object_id(user_id)}
        if visibility:
            query["visibility"] = visibility
        return await self.find_many(query, sort=[("created_at", -1)])
