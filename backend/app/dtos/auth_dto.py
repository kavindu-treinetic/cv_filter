from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.entities.user import Role, User


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=100)
    role: Role
    company_name: str | None = Field(default=None, max_length=120)

    @field_validator("full_name", "company_name")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v

    @model_validator(mode="after")
    def _recruiter_needs_company(self) -> "SignupRequest":
        if self.role == "recruiter" and not self.company_name:
            raise ValueError("company_name is required for recruiters")
        if self.role == "applicant":
            self.company_name = None
        return self


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)  # no format check on login: just look it up
    password: str = Field(min_length=1, max_length=72)


class UserResponse(BaseModel):
    id: str
    email: str
    role: Role
    full_name: str
    company_name: str | None
    created_at: datetime

    @classmethod
    def from_entity(cls, user: User) -> "UserResponse":
        return cls(id=user.id, email=user.email, role=user.role, full_name=user.full_name,  # type: ignore[arg-type]
                   company_name=user.company_name, created_at=user.created_at)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse
