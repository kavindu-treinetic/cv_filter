"""Generic repository: CRUD on one collection, returns entities.

Conversion rules (see entities/base.py):
  * entity -> document: `_id`, `*_id`, `*_ids` string values become ObjectId (recursively)
  * document -> entity: ObjectId values become str via PyObjectId
"""

from typing import Any, ClassVar, Generic, Iterable, TypeVar

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase

from app.entities.base import Entity

T = TypeVar("T", bound=Entity)


def to_object_id(value: str | ObjectId | None) -> ObjectId | None:
    if isinstance(value, ObjectId):
        return value
    if isinstance(value, str) and ObjectId.is_valid(value):
        return ObjectId(value)
    return None


def to_object_ids(values: Iterable[str | ObjectId]) -> list[ObjectId]:
    return [oid for oid in (to_object_id(v) for v in values) if oid is not None]


# reference fields whose name does not end in "_id"
_EXTRA_REF_KEYS = frozenset({"created_by"})


def _is_ref_key(key: str) -> bool:
    return key == "_id" or key.endswith("_id") or key in _EXTRA_REF_KEYS


def to_mongo(value: Any, key: str = "") -> Any:
    if isinstance(value, dict):
        return {k: to_mongo(v, k) for k, v in value.items()}
    if isinstance(value, list):
        if key.endswith("_ids"):
            return [to_object_id(v) or v for v in value]
        return [to_mongo(v) for v in value]
    if isinstance(value, str) and _is_ref_key(key):
        return to_object_id(value) or value
    return value


class BaseRepository(Generic[T]):
    collection_name: ClassVar[str]
    entity_cls: ClassVar[type[Entity]]

    def __init__(self, db: AsyncDatabase) -> None:
        self.collection: AsyncCollection = db[self.collection_name]

    # --- mapping ---------------------------------------------------------
    def _to_entity(self, doc: dict | None) -> T | None:
        return None if doc is None else self.entity_cls.model_validate(doc)  # type: ignore[return-value]

    def _to_doc(self, entity: T) -> dict:
        data = entity.model_dump(by_alias=True)
        if data.get("_id") is None:
            data.pop("_id", None)
        return to_mongo(data)

    # --- CRUD -------------------------------------------------------------
    async def insert(self, entity: T) -> T:
        result = await self.collection.insert_one(self._to_doc(entity))
        return entity.model_copy(update={"id": str(result.inserted_id)})

    async def get_by_id(self, entity_id: str | None) -> T | None:
        oid = to_object_id(entity_id)
        if oid is None:
            return None
        return self._to_entity(await self.collection.find_one({"_id": oid}))

    async def find_one(self, query: dict) -> T | None:
        return self._to_entity(await self.collection.find_one(query))

    async def find_many(
        self, query: dict, *, sort: list[tuple[str, int]] | None = None, skip: int = 0, limit: int = 0,
        projection: dict | None = None,
    ) -> list[T]:
        cursor = self.collection.find(query, projection)
        if sort:
            cursor = cursor.sort(sort)
        if skip:
            cursor = cursor.skip(skip)
        if limit:
            cursor = cursor.limit(limit)
        return [self._to_entity(doc) async for doc in cursor]  # type: ignore[misc]

    async def count(self, query: dict) -> int:
        return await self.collection.count_documents(query)

    async def update_fields(self, entity_id: str, fields: dict) -> T | None:
        oid = to_object_id(entity_id)
        if oid is None:
            return None
        doc = await self.collection.find_one_and_update(
            {"_id": oid}, {"$set": to_mongo(fields)}, return_document=ReturnDocument.AFTER
        )
        return self._to_entity(doc)

    async def replace(self, entity: T) -> T:
        await self.collection.replace_one({"_id": to_object_id(entity.id)}, self._to_doc(entity))
        return entity

    async def delete_by_id(self, entity_id: str) -> bool:
        oid = to_object_id(entity_id)
        if oid is None:
            return False
        return (await self.collection.delete_one({"_id": oid})).deleted_count == 1

    async def delete_many(self, query: dict) -> int:
        return (await self.collection.delete_many(query)).deleted_count

    async def ids(self, query: dict) -> list[str]:
        return [str(doc["_id"]) async for doc in self.collection.find(query, {"_id": 1})]
