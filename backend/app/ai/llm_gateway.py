"""The ONLY module that talks to the LLM (Ollama /api/chat).

Treats the model as an unreliable dependency:
  1. circuit breaker      - skip calls for a while after repeated failures
  2. retries + backoff    - on timeouts, connection errors, 429/5xx/524 (Cloudflare)
  3. constrained output   - `format` = JSON schema of the expected Pydantic model
  4. parse + repair       - strip code fences, json_repair, Pydantic validation
  5. re-prompt            - validation errors are sent back to the model to fix
  6. semantic checks      - optional `check` callback (e.g. "only mention known skills")
On final failure it raises LLMUnavailableError; services catch it and fall back.
"""

import asyncio
import json
import logging
import random
import re
import time
from collections.abc import Callable
from typing import TypeVar

import httpx
from json_repair import repair_json
from pydantic import BaseModel, ValidationError

from app.ai.circuit_breaker import CircuitBreaker
from app.core.config import Settings
from app.core.exceptions import LLMUnavailableError
from app.entities.llm_call import LlmCall, LlmOutcome
from app.repositories.llm_call_repository import LlmCallRepository

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)
Check = Callable[[T], list[str]]

_RETRYABLE_STATUS = {408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524}
_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


class _Retryable(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class _Fatal(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class _BadOutput(Exception):
    pass


class LLMGateway:
    def __init__(
        self,
        settings: Settings,
        breaker: CircuitBreaker,
        call_log: LlmCallRepository | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self.breaker = breaker
        self.call_log = call_log
        self._client = httpx.AsyncClient(
            base_url=settings.ollama_url.rstrip("/"),
            timeout=httpx.Timeout(settings.ollama_timeout_seconds, connect=10.0),
            transport=transport,
        )
        self._semaphore = asyncio.Semaphore(max(1, settings.llm_max_concurrency))
        self._probe_cache: tuple[float, bool] | None = None

    async def close(self) -> None:
        await self._client.aclose()

    # --- public API ---------------------------------------------------------
    async def generate(
        self,
        *,
        task: str,
        system: str,
        user: str,
        schema: type[T],
        temperature: float = 0.0,
        think: bool = False,
        check: Check | None = None,
    ) -> T:
        started = time.monotonic()
        if not self.breaker.allow():
            await self._log(task, 0, started, "circuit_open", "CIRCUIT_OPEN")
            raise LLMUnavailableError(task, "circuit open")

        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        last_error = "unknown"
        attempts = 0
        async with self._semaphore:
            for attempt in range(1, self.settings.llm_max_attempts + 1):
                attempts = attempt
                try:
                    raw = await self._chat(messages, schema, temperature, think)
                except _Retryable as exc:
                    last_error = exc.code
                    logger.warning("LLM %s attempt %d failed: %s", task, attempt, exc.code)
                    if attempt < self.settings.llm_max_attempts:
                        await asyncio.sleep(self._backoff(attempt))
                    continue
                except _Fatal as exc:
                    last_error = exc.code
                    logger.error("LLM %s fatal error: %s", task, exc.code)
                    break

                try:
                    result = self._parse(raw, schema)
                    problems = check(result) if check else []
                    if problems:
                        raise _BadOutput("; ".join(problems))
                except (_BadOutput, ValidationError, ValueError) as exc:
                    last_error = "INVALID_OUTPUT"
                    logger.warning("LLM %s attempt %d invalid output: %s", task, attempt, str(exc)[:300])
                    messages = messages[:2] + [
                        {"role": "assistant", "content": raw[:4000]},
                        {"role": "user", "content": self._repair_prompt(str(exc))},
                    ]
                    continue

                self.breaker.record_success()
                await self._log(task, attempts, started, "ok" if attempt == 1 else "recovered", None)
                return result

        self.breaker.record_failure()
        await self._log(task, attempts, started, "failed", last_error)
        raise LLMUnavailableError(task, last_error)

    async def probe(self, ttl_seconds: float = 30.0) -> bool:
        """Cheap reachability check for /api/health (cached)."""
        now = time.monotonic()
        if self._probe_cache and now - self._probe_cache[0] < ttl_seconds:
            return self._probe_cache[1]
        ok = False
        try:
            resp = await self._client.get("/api/tags", timeout=5.0)
            if resp.status_code == 200:
                names = {m.get("name") for m in resp.json().get("models", [])}
                ok = self.settings.ollama_model in names
        except (httpx.HTTPError, ValueError):
            ok = False
        self._probe_cache = (now, ok)
        return ok

    # --- internals ------------------------------------------------------------
    async def _chat(self, messages: list[dict], schema: type[BaseModel], temperature: float, think: bool) -> str:
        payload = {
            "model": self.settings.ollama_model,
            "messages": messages,
            "stream": False,
            "think": think,
            "format": schema.model_json_schema(),
            "keep_alive": "30m",
            "options": {"temperature": temperature, "num_ctx": self.settings.ollama_num_ctx},
        }
        try:
            resp = await self._client.post("/api/chat", json=payload)
        except httpx.TimeoutException as exc:
            raise _Retryable("TIMEOUT") from exc
        except httpx.TransportError as exc:
            raise _Retryable("CONNECTION_ERROR") from exc

        if resp.status_code in _RETRYABLE_STATUS:
            raise _Retryable(f"HTTP_{resp.status_code}")
        if resp.status_code >= 400:
            # e.g. 404 unknown model, 400 prompt longer than context: retrying will not help
            raise _Fatal(f"HTTP_{resp.status_code}")
        try:
            content = resp.json()["message"]["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise _Retryable("MALFORMED_ENVELOPE") from exc
        if not isinstance(content, str) or not content.strip():
            raise _Retryable("EMPTY_RESPONSE")
        return content

    @staticmethod
    def _parse(raw: str, schema: type[T]) -> T:
        text = _FENCE.sub("", raw.strip()).strip()
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            data = json.loads(repair_json(text))
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON object")
        return schema.model_validate(data)

    @staticmethod
    def _repair_prompt(error: str) -> str:
        return (
            "Your previous reply was rejected: "
            f"{error[:1500]}\n"
            "Reply again with ONLY a corrected JSON object that matches the required schema. "
            "Do not add any text outside the JSON."
        )

    @staticmethod
    def _backoff(attempt: int) -> float:
        return min(2 ** (attempt - 1) + random.random(), 10.0)

    async def _log(self, task: str, attempts: int, started: float, outcome: LlmOutcome, error: str | None) -> None:
        if self.call_log is None:
            return
        try:
            await self.call_log.insert(
                LlmCall(
                    task=task,
                    model=self.settings.ollama_model,
                    attempts=attempts,
                    latency_ms=int((time.monotonic() - started) * 1000),
                    outcome=outcome,
                    error_code=error,
                )
            )
        except Exception as exc:  # noqa: BLE001 - logging must never break a request
            logger.warning("Could not log LLM call: %s", exc)
