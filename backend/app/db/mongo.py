"""MongoDB client lifecycle (PyMongo async API)."""

import logging

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

logger = logging.getLogger(__name__)


class Mongo:
    def __init__(self, uri: str, db_name: str) -> None:
        # tz_aware: datetimes come back as UTC-aware, matching what we store
        self.client: AsyncMongoClient = AsyncMongoClient(uri, tz_aware=True, serverSelectionTimeoutMS=5000)
        self.db: AsyncDatabase = self.client[db_name]

    async def ping(self) -> bool:
        try:
            await self.client.admin.command("ping")
            return True
        except Exception as exc:  # noqa: BLE001 - health check must never raise
            logger.warning("Mongo ping failed: %s", exc)
            return False

    async def close(self) -> None:
        await self.client.close()
