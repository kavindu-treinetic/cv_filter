from app.entities.application import Application
from app.repositories.base_repository import BaseRepository, to_object_id, to_object_ids


class ApplicationRepository(BaseRepository[Application]):
    collection_name = "applications"
    entity_cls = Application

    async def find_by_job_and_applicant(self, job_id: str, applicant_id: str) -> Application | None:
        return await self.find_one({"job_id": to_object_id(job_id), "applicant_id": to_object_id(applicant_id)})

    async def list_by_job(self, job_id: str) -> list[Application]:
        return await self.find_many({"job_id": to_object_id(job_id)}, sort=[("created_at", -1)])

    async def list_by_applicant(self, applicant_id: str) -> list[Application]:
        return await self.find_many({"applicant_id": to_object_id(applicant_id)}, sort=[("created_at", -1)])

    async def exists_for_profile_in_jobs(self, profile_id: str, job_ids: list[str]) -> bool:
        return await self.count({"profile_id": to_object_id(profile_id), "job_id": {"$in": to_object_ids(job_ids)}}) > 0

    async def delete_by_profile_ids(self, profile_ids: list[str]) -> int:
        return await self.delete_many({"profile_id": {"$in": to_object_ids(profile_ids)}})
