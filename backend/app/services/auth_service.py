from pymongo.errors import DuplicateKeyError

from app.core.config import Settings
from app.core.exceptions import ConflictError, UnauthorizedError
from app.core.security import create_access_token, hash_password, verify_password
from app.dtos.auth_dto import SignupRequest
from app.entities.user import User
from app.repositories.user_repository import UserRepository


class AuthService:
    def __init__(self, users: UserRepository, settings: Settings) -> None:
        self.users = users
        self.settings = settings

    async def signup(self, req: SignupRequest) -> tuple[User, str, int]:
        email = req.email.lower().strip()
        if await self.users.get_by_email(email):
            raise ConflictError("An account with this email already exists", code="EMAIL_TAKEN")
        user = User(
            email=email,
            password_hash=hash_password(req.password),
            role=req.role,
            full_name=req.full_name,
            company_name=req.company_name,
        )
        try:
            user = await self.users.insert(user)
        except DuplicateKeyError as exc:  # race between check and insert
            raise ConflictError("An account with this email already exists", code="EMAIL_TAKEN") from exc
        token, expires_in = create_access_token(self.settings, user.id, user.role)  # type: ignore[arg-type]
        return user, token, expires_in

    async def login(self, email: str, password: str) -> tuple[User, str, int]:
        user = await self.users.get_by_email(email)
        if user is None or not verify_password(password, user.password_hash):
            raise UnauthorizedError("Invalid email or password", code="INVALID_CREDENTIALS")
        token, expires_in = create_access_token(self.settings, user.id, user.role)  # type: ignore[arg-type]
        return user, token, expires_in
