# Backend: CV Filter API

FastAPI + MongoDB + `gemma4:26b` (Ollama). Layered: **controller → service → repository**, with **DTOs** for
the API contract and **entities** for stored documents.

- API guide for frontend developers: [../docs/API.md](../docs/API.md)
- Live Swagger UI: http://localhost:8000/docs (ReDoc: `/redoc`, schema: `/openapi.json`)
- Design: [../docs/PLAN.md](../docs/PLAN.md) · Database: [../docs/DATABASE.md](../docs/DATABASE.md)

## Run it (3 ways)

All settings come from environment variables / `.env` (see [`../.env.example`](../.env.example)).
First time: `cp .env.example .env` in the repo root and set `JWT_SECRET`.

### 1. Full stack with Docker Compose (production-like)
```bash
# repo root
docker compose up -d --build
docker compose exec backend python -m app.scripts.seed     # demo users + 15 jobs
# App: http://localhost:8080 · API docs: http://localhost:8000/docs
```

### 2. MongoDB in Docker, backend on your machine (development)
```bash
# repo root
docker compose -f docker-compose.services.yml up -d        # Mongo on localhost:27017
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
python -m app.scripts.seed
```
Optional DB UI: `docker compose -f docker-compose.services.yml --profile tools up -d` then http://localhost:8081.

### 3. No Docker at all
Install MongoDB Community 7 locally (or point `MONGO_URI` at any MongoDB), then follow the steps in option 2
from `cd backend`. For `.doc` uploads install `antiword` (`sudo apt install antiword` / `brew install antiword`)
or LibreOffice. Python ≥ 3.12.

### Demo data
```bash
python -m app.scripts.seed            # recruiter@example.com / applicant@example.com, password Demo@12345
python -m app.scripts.make_samples    # sample CVs + JD in ../samples (pdf, docx, doc)
```

## Tests
```bash
pytest -q
```
Unit tests cover the riskiest parts: LLM gateway (malformed JSON, timeouts, 524, circuit breaker), grounding
(hallucinated skills dropped, verbatim evidence), scoring formula, roadmap grid, experience-years merging and
file parsers.

## Folder map

| Folder | Layer | Rule |
|---|---|---|
| `app/controllers/` | HTTP | Parse DTOs, apply auth guard, call one service method, map to response DTO |
| `app/services/` | Business logic | No HTTP objects; raise `DomainError`s; orchestrate repos / AI / parsers |
| `app/repositories/` | Data access | One collection each; return entities |
| `app/entities/` | Stored shape | Mirrors docs/DATABASE.md |
| `app/dtos/` | API shape | Request validation + response models (never expose entities) |
| `app/ai/` | AI layer | `llm_gateway.py` is the only code that calls the LLM; grounding, taxonomy, prompts, fallbacks |
| `app/parsers/` | Files | pdf / docx / doc text extraction, magic-byte checks |
| `app/core/` | Cross-cutting | settings, security (JWT, bcrypt), DI wiring, error mapping |
| `app/db/` | Infra | Mongo client, index creation |

## How the AI is kept honest

1. **Grounded extraction:** the built-in skill list (`app/ai/data/skill_taxonomy.json`) and the LLM both propose
   skills. A skill is stored only if it literally appears in the CV, and the evidence quote is always copied
   from the CV text.
2. **Deterministic scores:** code computes every score and stores it in `match_results`. The LLM only explains
   results, and any explanation that mentions a skill missing from the data is rejected and re-prompted.
3. **Resilience:** JSON-schema constrained output, Pydantic validation, repair re-prompts, retries with
   backoff, and a circuit breaker. If the LLM still fails, the endpoint returns template output with
   `degraded: true`. An LLM failure never causes a 500 error.
4. **Prompt injection:** documents are wrapped as data, and rankings come from code, so text inside a CV
   cannot change its rank.
