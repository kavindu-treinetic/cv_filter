from app.ai.llm_gateway import LLMGateway
from app.db.mongo import Mongo
from app.dtos.health_dto import HealthResponse
from app.parsers.doc_parser import doc_support_available
from app.repositories.llm_call_repository import LlmCallRepository


class HealthService:
    def __init__(self, mongo: Mongo, llm: LLMGateway, llm_calls: LlmCallRepository) -> None:
        self.mongo = mongo
        self.llm = llm
        self.llm_calls = llm_calls

    async def check(self) -> HealthResponse:
        mongo_ok = await self.mongo.ping()
        reachable = await self.llm.probe()
        circuit = self.llm.breaker.state
        if not reachable or circuit == "open":
            llm = "down"
        elif circuit == "half_open" or self.llm.breaker.failures > 0:
            llm = "degraded"
        else:
            llm = "ok"
        stats = await self.llm_calls.stats_since(60) if mongo_ok else {}
        p50 = await self.llm_calls.latency_p50_ms(60) if mongo_ok else None
        return HealthResponse(api="ok", mongo="ok" if mongo_ok else "down", llm=llm, llm_circuit=circuit,
                              model=self.llm.settings.ollama_model, llm_latency_p50_ms=p50,
                              llm_calls_last_hour=stats, doc_support=doc_support_available())
