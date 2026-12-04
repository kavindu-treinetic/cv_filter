from app.entities.roadmap import Roadmap
from app.repositories.base_repository import BaseRepository, to_object_id


class RoadmapRepository(BaseRepository[Roadmap]):
    collection_name = "roadmaps"
    entity_cls = Roadmap

    async def list_by_applicant(self, applicant_id: str, limit: int = 50) -> list[Roadmap]:
        return await self.find_many(
            {"applicant_id": to_object_id(applicant_id)}, sort=[("created_at", -1)], limit=limit
        )
