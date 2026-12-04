"""FastAPI application factory.

Run:  uvicorn app.main:app --reload --port 8000      (from the backend/ folder)
Docs: http://localhost:8000/docs   (Swagger)   ·   http://localhost:8000/redoc
"""

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse

from app.ai.circuit_breaker import CircuitBreaker
from app.ai.llm_gateway import LLMGateway
from app.ai.taxonomy import Taxonomy
from app.controllers import (
    applicant_controller,
    auth_controller,
    file_controller,
    health_controller,
    job_controller,
    profile_controller,
    recruiter_controller,
)
from app.core.config import Settings, get_settings
from app.core.error_handlers import register_error_handlers
from app.db.indexes import ensure_indexes
from app.db.mongo import Mongo
from app.dtos.common import ErrorResponse
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.llm_call_repository import LlmCallRepository

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("app")


async def _init_database(mongo: Mongo) -> None:
    for attempt in range(1, 6):
        try:
            await ensure_indexes(mongo.db)
            interrupted = await EvaluationRepository(mongo.db).mark_interrupted()
            if interrupted:
                logger.info("Marked %d interrupted evaluation(s) as failed", interrupted)
            return
        except Exception as exc:  # noqa: BLE001
            logger.warning("MongoDB not ready (attempt %d/5): %s", attempt, exc)
            await asyncio.sleep(2)
    logger.error("Could not initialise MongoDB; the API will report mongo=down on /api/health")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if settings.jwt_secret == "change-me":
            logger.warning("JWT_SECRET is the default value: set it in .env")
        settings.upload_dir.mkdir(parents=True, exist_ok=True)
        mongo = Mongo(settings.mongo_uri, settings.mongo_db)
        await _init_database(mongo)
        breaker = CircuitBreaker(settings.llm_breaker_threshold, settings.llm_breaker_cooldown_seconds)
        app.state.settings = settings
        app.state.mongo = mongo
        app.state.taxonomy = Taxonomy.load()
        app.state.llm = LLMGateway(settings, breaker, LlmCallRepository(mongo.db))
        logger.info("Started: mongo=%s/%s llm=%s model=%s uploads=%s", settings.mongo_uri.split("@")[-1],
                    settings.mongo_db, settings.ollama_url, settings.ollama_model, settings.upload_dir)
        yield
        await app.state.llm.close()
        await mongo.close()

    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=(
            "AI-powered recruitment & career gap analysis. Every response uses the envelope "
            "`{data, degraded, warnings}`; errors use `{error: {code, message, details}}`. "
            "Authenticate with `Authorization: Bearer <token>` (see /api/auth). Full guide: docs/API.md"
        ),
        lifespan=lifespan,
        responses={
            401: {"model": ErrorResponse, "description": "Missing/invalid token"},
            403: {"model": ErrorResponse, "description": "Wrong role"},
            404: {"model": ErrorResponse, "description": "Not found (or not yours)"},
            422: {"model": ErrorResponse, "description": "Validation error"},
        },
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_error_handlers(app)
    for module in (health_controller, auth_controller, file_controller, profile_controller, job_controller,
                   applicant_controller, recruiter_controller):
        app.include_router(module.router)

    @app.get("/", include_in_schema=False)
    async def root():
        return RedirectResponse("/docs")

    return app


app = create_app()
