from app.entities.user import User
from app.repositories.base_repository import BaseRepository


class UserRepository(BaseRepository[User]):
    collection_name = "users"
    entity_cls = User

    async def get_by_email(self, email: str) -> User | None:
        return await self.find_one({"email": email.lower().strip()})
