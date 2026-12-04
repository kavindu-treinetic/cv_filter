from app.entities.gap_analysis import GapAnalysis
from app.repositories.base_repository import BaseRepository, to_object_id, to_object_ids


class GapAnalysisRepository(BaseRepository[GapAnalysis]):
    collection_name = "gap_analyses"
    entity_cls = GapAnalysis

    async def list_by_applicant(self, applicant_id: str, limit: int = 50) -> list[GapAnalysis]:
        return await self.find_many(
            {"applicant_id": to_object_id(applicant_id)}, sort=[("created_at", -1)], limit=limit
        )

    async def ids_by_match_ids(self, match_ids: list[str]) -> list[str]:
        return await self.ids({"match_id": {"$in": to_object_ids(match_ids)}})
