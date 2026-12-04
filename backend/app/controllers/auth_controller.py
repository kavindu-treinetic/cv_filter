from fastapi import APIRouter, Depends, status

from app.core.dependencies import ServiceFactory, get_current_user, get_services
from app.dtos.auth_dto import LoginRequest, SignupRequest, TokenResponse, UserResponse
from app.dtos.common import ApiResponse
from app.entities.user import User

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", response_model=ApiResponse[TokenResponse], status_code=status.HTTP_201_CREATED,
             summary="Self sign-up (applicant or recruiter). Returns a token, so the user is logged in.")
async def signup(body: SignupRequest, services: ServiceFactory = Depends(get_services)):
    user, token, expires_in = await services.auth.signup(body)
    return ApiResponse(data=TokenResponse(access_token=token, expires_in=expires_in, user=UserResponse.from_entity(user)))


@router.post("/login", response_model=ApiResponse[TokenResponse], summary="Log in with email + password")
async def login(body: LoginRequest, services: ServiceFactory = Depends(get_services)):
    user, token, expires_in = await services.auth.login(body.email, body.password)
    return ApiResponse(data=TokenResponse(access_token=token, expires_in=expires_in, user=UserResponse.from_entity(user)))


@router.get("/me", response_model=ApiResponse[UserResponse], summary="Current user")
async def me(user: User = Depends(get_current_user)):
    return ApiResponse(data=UserResponse.from_entity(user))
