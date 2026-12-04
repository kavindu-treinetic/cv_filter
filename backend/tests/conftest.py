import pytest

from app.ai.taxonomy import Taxonomy
from app.core.config import Settings


@pytest.fixture(scope="session")
def taxonomy() -> Taxonomy:
    return Taxonomy.load()


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        _env_file=None, ollama_url="http://llm.test", llm_max_attempts=3, llm_breaker_threshold=2,
        llm_breaker_cooldown_seconds=60, upload_dir=tmp_path, jwt_secret="test-secret",
    )
