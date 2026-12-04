import json

import httpx
import pytest
from pydantic import BaseModel

from app.ai.circuit_breaker import CircuitBreaker
from app.ai.llm_gateway import LLMGateway
from app.core.exceptions import LLMUnavailableError


class Out(BaseModel):
    name: str
    count: int


def ollama(content: str) -> httpx.Response:
    return httpx.Response(200, json={"message": {"role": "assistant", "content": content}})


def gateway(settings, responses):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        i = min(calls["n"], len(responses) - 1)
        calls["n"] += 1
        r = responses[i]
        if isinstance(r, Exception):
            raise r
        return r

    gw = LLMGateway(settings, CircuitBreaker(settings.llm_breaker_threshold, 60), None, httpx.MockTransport(handler))
    gw._backoff = staticmethod(lambda attempt: 0)  # no sleeping in tests
    return gw, calls


async def gen(gw, **kw):
    return await gw.generate(task="t", system="s", user="u", schema=Out, **kw)


async def test_valid_json(settings):
    gw, calls = gateway(settings, [ollama('{"name": "a", "count": 1}')])
    assert (await gen(gw)).count == 1 and calls["n"] == 1


async def test_fenced_and_broken_json_is_repaired(settings):
    gw, _ = gateway(settings, [ollama('```json\n{"name": "a", "count": 2,}\n```')])
    assert (await gen(gw)).count == 2


async def test_wrong_types_trigger_reprompt(settings):
    gw, calls = gateway(settings, [ollama('{"name": "a", "count": "many"}'), ollama('{"name": "a", "count": 3}')])
    assert (await gen(gw)).count == 3 and calls["n"] == 2


async def test_timeouts_and_524_are_retried(settings):
    gw, calls = gateway(settings, [httpx.ReadTimeout("slow"), httpx.Response(524), ollama('{"name": "x", "count": 4}')])
    assert (await gen(gw)).count == 4 and calls["n"] == 3


async def test_fatal_4xx_is_not_retried(settings):
    gw, calls = gateway(settings, [httpx.Response(404, json={"error": "model not found"})])
    with pytest.raises(LLMUnavailableError):
        await gen(gw)
    assert calls["n"] == 1


async def test_semantic_check_failure_exhausts_then_raises(settings):
    gw, calls = gateway(settings, [ollama('{"name": "bad", "count": 1}')])
    with pytest.raises(LLMUnavailableError):
        await gen(gw, check=lambda o: ["name must be good"] if o.name == "bad" else [])
    assert calls["n"] == settings.llm_max_attempts


async def test_circuit_opens_after_repeated_failures(settings):
    gw, calls = gateway(settings, [httpx.ConnectError("down")])
    for _ in range(settings.llm_breaker_threshold):
        with pytest.raises(LLMUnavailableError):
            await gen(gw)
    before = calls["n"]
    with pytest.raises(LLMUnavailableError):
        await gen(gw)
    assert calls["n"] == before  # circuit open: no network call at all
    assert gw.breaker.state == "open"


async def test_request_uses_schema_and_fixed_context(settings):
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        return ollama('{"name": "a", "count": 1}')

    gw = LLMGateway(settings, CircuitBreaker(5, 60), None, httpx.MockTransport(handler))
    await gen(gw)
    assert seen["format"]["properties"]["count"]["type"] == "integer"
    assert seen["options"]["num_ctx"] == settings.ollama_num_ctx and seen["think"] is False
