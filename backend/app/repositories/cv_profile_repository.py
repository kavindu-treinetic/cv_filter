from app.entities.cv_profile import CvProfile
from app.repositories.base_repository import BaseRepository, to_object_id, to_object_ids


class CvProfileRepository(BaseRepository[CvProfile]):
    collection_name = "cv_profiles"
    entity_cls = CvProfile

    async def find_by_file(self, file_id: str, extractor_version: int) -> CvProfile | None:
        return await self.find_one({"file_id": to_object_id(file_id), "extractor_version": extractor_version})

    async def list_by_owner(self, owner_id: str) -> list[CvProfile]:
        return await self.find_many({"owner_id": to_object_id(owner_id)}, sort=[("created_at", -1)])

    async def list_by_ids(self, ids: list[str]) -> list[CvProfile]:
        return await self.find_many({"_id": {"$in": to_object_ids(ids)}})

    async def count_by_owner_and_source(self, owner_id: str, source: str) -> int:
        return await self.count({"owner_id": to_object_id(owner_id), "source": source})

    async def ids_by_file_ids(self, file_ids: list[str]) -> list[str]:
        return await self.ids({"file_id": {"$in": to_object_ids(file_ids)}})
