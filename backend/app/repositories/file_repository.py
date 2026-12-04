from app.entities.file import StoredFile
from app.repositories.base_repository import BaseRepository, to_object_id


class FileRepository(BaseRepository[StoredFile]):
    collection_name = "files"
    entity_cls = StoredFile

    async def find_by_owner_and_sha(self, owner_id: str, sha256: str) -> StoredFile | None:
        return await self.find_one({"owner_id": to_object_id(owner_id), "sha256": sha256})

    async def list_by_owner(self, owner_id: str, kind: str | None = None) -> list[StoredFile]:
        query: dict = {"owner_id": to_object_id(owner_id)}
        if kind:
            query["kind"] = kind
        return await self.find_many(query, sort=[("created_at", -1)])
