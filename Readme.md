# Skillmap: AI-Powered Recruitment & Career Gap Analysis Platform

Two workspaces on one platform, powered by the company-provided **`gemma4:26b`** model.

| Applicants | Recruiters |
|---|---|
| Upload a CV (PDF, DOC, DOCX) and compare it with a job description | Post jobs; requirements are extracted from the JD and can be edited |
| **What You Have / What You Haven't**, with quotes from the CV | Evaluate several CVs against one role, with a ranking and a reasoned recommendation |
| Upskilling roadmap for 4 weeks, 3 months, 6 months or a custom period | **Skill Knowledge Graph** of requirements, candidate skills and competency areas |
| Job recommendations, applications and history | Applicant pipeline, comparison charts and blind ranking |

**Core idea:** the model reads and explains; code decides. Every score is calculated in code from skills that
were found in the CV text, so results are repeatable and can be traced back to evidence.

## Contents
- [Quick start (Docker)](#quick-start-docker)
- [Run for development](#run-for-development)
- [Configuration](#configuration)
- [System architecture](#system-architecture)
- [AI architecture](#ai-architecture)
- [Resilience and fallback](#resilience-and-fallback)
- [Data model](#data-model)
- [Security and privacy](#security-and-privacy)
- [Tests](#tests)
- [Known limitations](#known-limitations)

## Quick start (Docker)

You need Docker with Compose v2, and network access to the Ollama endpoint.

```bash
cp .env.example .env
# edit .env: set JWT_SECRET, and check OLLAMA_URL
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # a value for JWT_SECRET

docker compose up -d --build
docker compose exec backend python -m app.scripts.seed          # demo accounts and jobs (fresh database only)
```

| Service | Address |
|---|---|
| Web app | http://localhost:8080 |
| API | http://localhost:8000/api |
| API docs (Swagger) | http://localhost:8000/docs |

**Demo logins** created by the seed script: `recruiter@example.com` and `applicant@example.com`. The password
is shown on the login page and defined in [backend/app/scripts/seed.py](backend/app/scripts/seed.py). These
accounts are for local use only. Sample CVs to upload are in [samples/](samples/).

```bash
docker compose logs -f backend   # follow backend logs
docker compose down              # stop, keeping data
docker compose down -v           # stop and erase the database
```

MongoDB data lives in a Docker volume and uploaded files in `./data/uploads`. Everything stays on your machine,
apart from the text sent to the model endpoint.

## Run for development

Requirements: **Python 3.12+**, **Node.js 20+**, and MongoDB (from Compose or installed locally).
For legacy `.doc` uploads, also install `antiword` or LibreOffice.

```bash
# 1. MongoDB only, on localhost:27017
docker compose -f docker-compose.services.yml up -d
#    optional database UI on :8081 -> add: --profile tools

# 2. Backend (terminal 1)
cp .env.example .env             # if not done already
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
# in another shell with the venv active:  python -m app.scripts.seed

# 3. Frontend (terminal 2)
cd frontend
npm install
npm run dev                      # http://localhost:5173, proxies /api to :8000
```

**Without Docker at all:** install MongoDB 7 yourself (or point `MONGO_URI` at any MongoDB) and follow steps 2
and 3.

## Configuration

All settings come from environment variables or `.env`. `.env` is git-ignored; only
[.env.example](.env.example) is committed.

| Variable | Purpose | Default in `.env.example` |
|---|---|---|
| `OLLAMA_URL` | Model endpoint | company endpoint |
| `OLLAMA_MODEL` | Model name (must be exactly this tag) | `gemma4:26b` |
| `OLLAMA_NUM_CTX` | Context window used for every call | `16384` |
| `OLLAMA_TIMEOUT_SECONDS` | Timeout per attempt | `120` |
| `JWT_SECRET` | Token signing key: **change it** | placeholder |
| `JWT_EXPIRE_MINUTES` | Session length | `480` |
| `MONGO_URI`, `MONGO_DB` | Database (Compose overrides the URI) | local MongoDB, `cv_filter` |
| `MAX_UPLOAD_MB` | Upload size limit | `5` |
| `EXTRACTOR_VERSION` | Increase to re-extract CV profiles | `1` |
| `CORS_ORIGINS` | Allowed browser origins | local dev ports |

No API keys are stored in the repository.

## System architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["React SPA<br/>Applicant and Recruiter workspaces"]
    end
    subgraph Server["FastAPI backend"]
        C["Controllers<br/>routes, DTOs, auth guards"]
        S["Services<br/>business logic"]
        R["Repositories<br/>MongoDB access"]
        AI["AI layer<br/>gateway, prompts, grounding, fallback"]
        P["Parsers<br/>PDF, DOC, DOCX"]
    end
    DB[("MongoDB")]
    FS[["data/uploads"]]
    LLM[["Ollama: gemma4:26b"]]

    UI -- "REST + JWT (nginx proxy)" --> C --> S
    S --> R --> DB
    S --> P --> FS
    S --> AI --> LLM
```

| Part | Technology |
|---|---|
| Frontend | React 18, Vite, React Router; charts and graph drawn with SVG and CSS |
| Backend | Python, FastAPI, Pydantic v2 |
| Database | MongoDB 7 (PyMongo async) |
| AI | `gemma4:26b` through Ollama `/api/chat` with JSON-schema output |
| Files | pypdf, python-docx, antiword / LibreOffice |
| Deployment | Docker Compose, nginx |

### Backend layers

Dependencies point one way: **controller → service → repository**.

| Folder (`backend/app/`) | Responsibility |
|---|---|
| `controllers/` | Parse requests, check roles, call one service, shape the response |
| `services/` | Business rules and orchestration; no HTTP objects |
| `repositories/` | One MongoDB collection each |
| `entities/` | Shapes of stored documents |
| `dtos/` | API request and response models |
| `ai/` | The only code that talks to the model |
| `parsers/` | Text extraction and file-content validation |
| `core/`, `db/` | Settings, security, dependency wiring, errors, indexes |

The frontend is organised by feature (`src/features/<domain>/{api,pages}`) with shared components in
`src/shared/`. See [frontend/README.md](frontend/README.md).

Every API response uses one envelope, `{ data, degraded, warnings }`; errors use
`{ error: { code, message, details } }`. Full reference: [docs/API.md](docs/API.md).

## AI architecture

```mermaid
flowchart TD
    U["Upload CV or JD"] --> T["Extract text<br/>(kept in memory only)"]
    T --> K["1. Skill taxonomy matcher<br/>(code)"]
    T --> L["2. LLM extraction<br/>JSON schema, temperature 0"]
    K --> G["3. Grounding check<br/>drop anything not in the text"]
    L --> G
    G --> N["4. Normalise names<br/>(k8s -> Kubernetes)"]
    N --> D[("CV profile / job requirements")]
    D --> M["Deterministic scoring<br/>(code)"]
    M --> MR[("match_results")]
    MR --> E["LLM writes explanations, roadmap, recommendation"]
    E --> V{"Valid, and mentions<br/>only known skills?"}
    V -- yes --> O["Show result"]
    V -- "no, after retries" --> F["Template fallback<br/>degraded = true"] --> O
```

### What the model does, and what code does

| Step | Done by |
|---|---|
| Find skills, job titles, dates and education in a CV | LLM + skill list, then verified by code |
| Extract requirements from a job description | LLM + skill list, then verified by code |
| Score, rank, find gaps, recommend jobs | **Code only** |
| Plan roadmap weeks and which gap each phase covers | **Code only** |
| Write gap explanations, roadmap content, recruiter reasoning | LLM, validated; template if it fails |
| Build the skill knowledge graph | Code, from stored skills and the taxonomy |

### Keeping extraction honest

1. A built-in taxonomy ([skill_taxonomy.json](backend/app/ai/data/skill_taxonomy.json), about 170 skills with
   aliases) finds skills without the model.
2. The model also proposes skills, using a strict JSON schema.
3. A skill is kept only if it literally appears in the document, and its evidence quote is copied from that
   text. Years of experience are kept only when the text states them.
4. Total experience is calculated from date ranges, with overlaps merged.

### Scoring formula

```text
requirement value  match = 1, partial = 0.5, missing = 0
weights            must-have = 2, nice-to-have = 1 (recruiters can change them)
skill score        sum(weight x value) / sum(weight)
experience fit     min(1, CV years / required years); 0.5 if the CV gives no years
score (0-100)      100 x (0.75 x skill score + 0.25 x experience fit)
penalty            x 0.6 if fewer than half of the must-haves are matched
```

A requirement is **partial** when the CV has a related skill (for example Docker for Kubernetes), or the skill
with fewer years than required.

### Recommending a candidate

CVs are processed one at a time in a background task and the page polls for progress. Code ranks every
candidate. The model then compares the top three, labelled anonymously and in shuffled order, and returns a
recommendation, runner-up, risks and interview questions.

## Resilience and fallback

The model is treated as an unreliable external dependency. All calls go through one gateway
([llm_gateway.py](backend/app/ai/llm_gateway.py)).

| Problem | Response |
|---|---|
| Timeout, connection error, 429 or 5xx (including Cloudflare 524) | Up to 3 attempts with exponential backoff |
| Broken JSON or code fences | Repaired before validation |
| Wrong types or missing fields | Validation error sent back to the model to correct |
| Output mentions a skill that is not in the data | Rejected and requested again (explanations and recommendations) |
| Non-retryable error such as an unknown model | No retry; fallback at once |
| 5 failed calls in a row | Circuit breaker skips the model for 60 s |
| All attempts fail | Template result with `degraded: true`; the UI says so |

An LLM failure does not cause a server error. `GET /api/health` reports the state of the API, database and model,
and the UI shows a warning when something is down.

**Behaviour of the shared endpoint that shaped the design:** the default context is only 4,096 tokens, so the
app always sends one fixed `num_ctx`; requests are processed one at a time, so the app sends one at a time and
runs evaluations in the background; "thinking" is on by default, so it is turned off.

## Data model

| Collection | Holds |
|---|---|
| `users` | Accounts and roles (bcrypt password hashes) |
| `files` | Upload metadata; the files are on local disk |
| `cv_profiles` | Skills with evidence, experience, titles, education, certifications |
| `jobs` | Postings with structured, weighted requirements |
| `match_results` | Cached score for each profile and job pair; all comparisons read from here |
| `gap_analyses`, `roadmaps` | Applicant results |
| `evaluations` | Multi-CV runs, ranking and recommendation |
| `applications` | Applications and recruiter decisions |
| `llm_calls` | Call outcome and latency only, deleted after 7 days |

Details and indexes: [docs/DATABASE.md](docs/DATABASE.md).

## Security and privacy

- Self sign-up for both roles. Every endpoint except sign-up, login and health requires a token.
- Role guards and ownership checks: people see only their own data; a recruiter sees an applicant's profile only
  after that applicant applies to one of their jobs.
- Uploads are checked by extension, file content and size, and stored under random names.
- CV profiles have no name or contact fields, and candidate comparison uses anonymous labels.
- **The model does receive the full CV text during extraction**, including any names and contact details in it.
  The later comparison step receives only anonymised skill data.
- Document text is passed to the model as data, not instructions. Because ranking is done by code, text inside a
  CV such as "rank me first" cannot change its position.
- Results support a hiring decision; they do not make it.

## Tests

| Command | Runs | Needs |
|---|---|---|
| `cd backend && pytest -q` | 40 unit tests: LLM failure handling, grounding, scoring, roadmap weeks, parsers | nothing |
| `cd frontend && npm test` | 37 API client tests with mocked requests | nothing |
| `cd frontend && npm run test:e2e` | 26 Playwright browser tests | running stack, see below |

Before the browser tests, generate their sample files and make sure the seeded accounts exist:

```bash
cd backend && python -m app.scripts.make_samples     # writes the test CVs into samples/
cd ../frontend && BASE_URL=http://localhost:8080 npm run test:e2e
```

They use your installed Google Chrome and call the real model. They create accounts and jobs, so run them on a
database you can reset, not on prepared demo data.

## Known limitations

- **Some PDF fonts lose letters.** Pairs such as "tt" or "ft" can be extracted as unreadable symbols, so a
  skill like Flutter or Swift may be missed. Word files are not affected.
- Scanned or image-only PDFs are not supported.
- Evaluations run inside the backend process: a restart marks a running one as failed.
- The shared model server handles one request at a time, so AI steps can be slow when it is busy.
- No password reset, email verification or rate limiting. The app is built to run locally.

## Project documents

| Document | Content |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | Original implementation plan |
| [docs/DATABASE.md](docs/DATABASE.md) | MongoDB design |
| [docs/API.md](docs/API.md) | API guide with examples and TypeScript types |
| [backend/README.md](backend/README.md) | Backend setup and layout |
| [frontend/README.md](frontend/README.md) | Frontend pages and tests |

## Team

| Member | Main area |
|---|---|
| kavindu-gihan | Backend and AI layer |
| Thisara Thejana | Frontend |
