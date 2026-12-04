# AI-Powered Recruitment & Career Gap Analysis Platform

**Project report: how it works, why it is built this way, and how to present it**

R&D Kickoff Innovation Challenge · 2-person team · Model: `gemma4:26b`

---

## 1. The one-minute summary

We built a full-stack platform with two workspaces:

- **Applicants** upload a CV, compare it with a job description, see what they have and what they lack, get a week-by-week upskilling roadmap, and get matching job recommendations.
- **Recruiters** post jobs, evaluate many CVs against one role, get a ranked list with a recommended candidate and reasons, and explore a Skill Knowledge Graph.

The core design idea:

> **The AI reads and explains. Code verifies and decides the numbers.**

The language model extracts information from documents and writes explanations. Every score is calculated by ordinary code, and AI output is checked before it is stored. If the model fails, the platform still works with reduced quality and says so.

---

## 2. The problem and what we deliver

| Requirement from the challenge | What we built |
|---|---|
| Ingest a CV and a job description | Upload `.pdf`, `.doc`, `.docx`; or paste the job description as text |
| "What You Have" vs "What You Haven't" | Side-by-side gap analysis with match / partial / missing and a quote from the CV as evidence |
| Time-bound upskilling roadmap | 1 to 52 weeks, 1 to 40 hours per week, split into phases with objectives, activities, a project and a milestone |
| Skill Knowledge Graph | Interactive graph of job, requirements, candidates, skills and competency domains |
| Multi-CV evaluation and recommendation | Up to 30 candidates per run, ranked, top 3 compared by the AI, with risks and interview questions |
| Mandatory `gemma4:26b` | All AI calls go through one module that talks only to this model |
| Resilience and fallback | Validation, retries, repair, circuit breaker, template fallbacks |

**Added beyond the brief:** job recommendations from a CV, applying to jobs, editing extracted requirements, history pages, document management, sign-up and role-based access.

---

## 3. The model: how `gemma4:26b` works

### 3.1 What it is

These values were read from the company endpoint (`/api/show`).

| Property | Value |
|---|---|
| Base model | Google **Gemma 4 26B A4B**, open weights, Apache 2.0 |
| Size | 25.2 billion parameters |
| Design | Mixture of Experts: 128 experts, 8 used for each token |
| Layers | 30 |
| Compression | Quantized to 4-bit (`Q4_K_M`) |
| Maximum context | 262,144 tokens (we use 16,384) |
| Capabilities | Text completion, vision, tool use, thinking |
| Served by | Ollama on the company server |

### 3.2 In plain words

- A **language model** predicts the next piece of text (a *token*) again and again until the answer is complete. It does not look facts up in a database.
- **Mixture of Experts** means the model has many small specialist sub-networks and activates only a few of them for each token. We get the knowledge of a large model at a much lower computing cost.
- **Quantization** stores the model's numbers with fewer bits, so it needs far less memory, with a small loss of precision.
- The **context window** is how much text the model can see at once: instructions, document and answer together.

Because the model predicts likely text, it can produce confident but wrong output ("hallucination"). Most of our architecture exists to control that.

### 3.3 What we did and did not do with it

- We use the model **as it is**. There is no fine-tuning or training.
- We do not use embeddings, a vector database or RAG. Matching uses a skill list plus code.
- We do not use its vision capability, so scanned (image-only) CVs are not supported.

### 3.4 How we call it

| Setting | Value | Why |
|---|---|---|
| API | `POST /api/chat`, not streamed | We need the whole JSON before validating it |
| `format` | JSON schema of the expected answer | The model is constrained to the shape we need |
| `think` | `false` | Thinking mode produced about 3 times more output tokens in our test |
| `num_ctx` | 16,384, same for every call | The server default (4,096) rejects long prompts, and changing the value reloads the model |
| Temperature | 0 to 0.4 (table below) | Low for facts, slightly higher for writing |
| Timeout | 120 s per attempt | |
| Concurrency | 1 call at a time | The shared server processes one request at a time |
| Input limit | CV 40,000 characters, JD 15,000 | Stay within the context window |

### 3.5 The six AI tasks

| Task | When | Input | Output | Temp. | If the AI fails |
|---|---|---|---|---|---|
| CV extraction | A CV is processed | CV text | Skills with evidence, job history, education, certifications | 0.0 | Skill-list matching only |
| JD extraction | A job is created | JD text | Title, seniority, years, requirements (must / nice) | 0.0 | Skill-list matching only |
| Gap explanations | Gap analysis | Computed match results | Summary and one explanation per requirement | 0.3 | Template sentences |
| Roadmap | Roadmap request | Fixed phase grid and gap skills | Content for each phase | 0.4 | Template plan |
| Job-fit explanations | Recommendations | Top 5 computed matches | Why each job fits | 0.3 | Template sentences |
| Candidate decision | Recruiter evaluation | Top 3 anonymous candidates | Recommendation, risks, interview questions | 0.2 | Highest score wins |

---

## 4. System architecture

```mermaid
flowchart LR
  U[Browser<br/>React dashboards] -->|REST + JWT| N[nginx]
  N --> C[Controllers<br/>routes, validation, roles]
  C --> S[Services<br/>business logic]
  S --> R[Repositories] --> DB[(MongoDB)]
  S --> P[Parsers<br/>PDF, DOC, DOCX] --> F[[Uploaded files]]
  S --> A[AI layer<br/>gateway, prompts,<br/>grounding, fallback]
  A -->|HTTPS| M[[gemma4:26b<br/>Ollama]]
```

| Layer | Technology |
|---|---|
| Frontend | React 18, React Router, Vite; the graph is drawn with our own SVG code |
| Backend | Python 3.12, FastAPI, Pydantic v2, httpx |
| Database | MongoDB 7 |
| Document parsing | pypdf, python-docx, antiword / LibreOffice |
| Matching helpers | rapidfuzz (fuzzy text matching), 167-skill taxonomy in 13 categories with 224 aliases |
| Auth | JWT and bcrypt, with applicant and recruiter roles |
| Deployment | Docker Compose: MongoDB, backend, nginx frontend |

**Layer rules:** controllers handle HTTP only, services hold the logic, repositories are the only code that touches the database, and `llm_gateway.py` is the only code that calls the model.

---

## 5. The AI pipeline

### 5.1 Grounded extraction (no invented skills)

```mermaid
flowchart TD
  D[CV or JD file] --> T[Extract plain text]
  T --> L1[1. Skill-list matcher<br/>code, always runs]
  T --> L2[2. gemma4 extraction<br/>JSON with evidence quotes]
  L2 --> L3{3. Is the term really<br/>in the document?}
  L3 -- No --> X[Discarded and reported]
  L3 -- Yes --> L4[4. Normalize and merge<br/>k8s = Kubernetes]
  L1 --> L4
  L4 --> DB[(Stored profile)]
```

Rules enforced in code:

- A skill is stored only if it, or a known alias, **appears in the document**.
- The evidence quote is always **copied from the document**, never the model's paraphrase.
- "Years of experience" for a skill is kept only if the quote states that number.
- Total experience is **calculated by code** from the job date ranges. Overlapping jobs are not counted twice.
- Unusual spellings and skills outside our list are still kept if they are in the text.

### 5.2 Matching and scoring (no AI involved)

Each job requirement gets one status:

| Status | Meaning | Value |
|---|---|---|
| Match | The skill is in the CV | 1.0 |
| Partial | A related skill is in the CV, or fewer years than required | 0.5 |
| Missing | Neither | 0 |

```
skill_score    = sum(weight × value) / sum(weight)      must-have weight 2, nice-to-have 1
experience_fit = min(1, candidate_years / required_years)
                 1.0 if the job sets no minimum; 0.5 if the candidate's years are unknown
score          = 100 × (0.75 × skill_score + 0.25 × experience_fit)
                 × 0.6 if fewer than half of the must-haves are fully matched
```

**Worked example** (job asks for 5 years; candidate has 4):

| Requirement | Type | Weight | Status | Points |
|---|---|---|---|---|
| A | must | 2 | match | 2 |
| B | must | 2 | match | 2 |
| C | must | 2 | missing | 0 |
| D | nice | 1 | partial | 0.5 |

`skill_score = 4.5 / 7 = 0.643`, `experience_fit = 4 / 5 = 0.8`, must-haves 2 of 3 (no penalty), so **score = 68.2**.

The same CV and job always give the same score, and every point can be explained.

### 5.3 Resilience: the model is treated as unreliable

```mermaid
flowchart TD
  Q[AI request] --> B{Circuit breaker open?}
  B -- Yes --> FB[Template fallback<br/>degraded = true]
  B -- No --> C[Call model with JSON schema]
  C -- Timeout, 429, 5xx --> W[Wait with backoff] --> C
  C --> V{Valid JSON, schema<br/>and content checks?}
  V -- No --> RP[Send the error back<br/>and ask for a correction] --> C
  V -- Yes --> OK[Use the result]
  C -- Attempts used up<br/>or fatal error --> FB
  V -- Attempts used up --> FB
```

| Protection | What it does |
|---|---|
| Constrained output | The model must follow our JSON schema |
| Parse and repair | Removes code fences and repairs broken JSON |
| Schema validation | Pydantic rejects wrong types and missing fields |
| Content checks | For example: every requirement explained; no known skill that is absent from the data; chosen candidate must be one we sent |
| Self-correction | The error message is sent back to the model |
| Retries | Up to 3 attempts, shared between network errors and bad output |
| Circuit breaker | After 5 failed requests in a row, skip the model for 60 s |
| Fallback | Template output built only from stored data |
| Logging | Task, attempts, time and outcome are recorded, with no document text; kept for 7 days |
| Health check | `/api/health` shows API, database, model, latency and breaker state |

### 5.4 Safety and fairness

- **Prompt injection:** documents are wrapped in tags and the model is told to treat them as data only. Scores come from code, so instructions written inside a CV cannot change its score.
- **Bias reduction:** the model sees candidates as `C1`, `C2`, `C3` in random order, with skills and scores, not names or the CV itself.
- **Privacy:** the extracted raw CV text is not stored in the database; the uploaded file stays on the server's disk and only its owner can download it.
- **Upload safety:** file type is checked by content as well as extension, maximum 5 MB, stored under random names.
- **Secrets:** `.env` is not committed. The model endpoint needs no API key.

---

## 6. User journeys

### 6.1 Applicant

```mermaid
flowchart LR
  A[Sign up] --> B[Upload CV] --> C[Choose job<br/>or paste JD] --> D[Gap analysis] --> E[Roadmap]
  B --> F[Job recommendations] --> D
  F --> G[Apply]
```

**Roadmap logic:** code orders the gaps (missing must-haves first) and fixes the timeline: 1-week phases up to 4 weeks, 2-week phases up to 12 weeks, 4-week phases beyond that. The model only writes the content, so the plan always fits the requested time.

**Recommendations:** the database finds open jobs sharing skills with the CV, code scores them, and the model explains the top 5.

### 6.2 Recruiter

```mermaid
flowchart LR
  A[Post a job] --> B[Review requirements] --> C[Upload CVs<br/>or use applicants] --> D[Background evaluation] --> E[Ranking and<br/>recommendation] --> F[Skill graph]
```

The evaluation runs in the background and the screen checks progress every 2 seconds.

### 6.3 Skill Knowledge Graph

| Nodes | Links |
|---|---|
| Job, Skill, Candidate, Domain | Job *requires* Skill · Candidate *has* Skill · Skill *belongs to* Domain · Skill *related to* Skill |

It shows which requirements nobody covers, which only one candidate covers, and the CV evidence behind each link. It is built from stored data when requested, so it needs no AI call.

---

## 7. Data model

| Collection | Holds |
|---|---|
| `users` | Accounts and roles |
| `files` | Upload details |
| `cv_profiles` | Verified skills and experience |
| `jobs` | Postings and private JDs with requirements |
| `match_results` | One score per (profile, job), reused everywhere |
| `gap_analyses`, `roadmaps` | Applicant results |
| `evaluations`, `applications` | Recruiter results and job applications |
| `llm_calls` | Model call log |

Storing match results means a comparison is calculated once and reused until the job or the extractor version changes. Details: [DATABASE.md](DATABASE.md). API: [API.md](API.md).

---

## 8. Evidence that it works

| Check | Result |
|---|---|
| Backend unit tests (run while writing this report) | **40 of 40 passed** |
| Frontend API tests (from the recorded `frontend/test-results.txt`) | 37 of 37 passed |
| End-to-end browser tests | Written for sign-up, documents, applicant and recruiter flows; not run for this report |
| Health check on the running system | API, database and model all `ok`; median model time about 2.8 s |
| JD extraction, 11 logged calls | All succeeded first time; average 3.3 s (range 2.3 to 9.3 s) |

These are small samples from our own testing, not a benchmark. We have not measured extraction accuracy.

---

## 9. Design decisions to highlight

| Decision | Alternative | Why we chose it |
|---|---|---|
| Code calculates scores | Ask the AI to score CVs | Repeatable, explainable, harder to manipulate |
| Skill list **and** AI extraction | Either one alone | The list is reliable; the AI finds what the list misses |
| Verify every extracted item | Trust the model | Stops invented skills reaching the database |
| Code builds the roadmap timeline | Let the AI plan freely | The plan always fits the requested time |
| Compare only the top 3 with AI | Send all CVs in one prompt | Small prompt, faster, more reliable |
| Template fallbacks | Show an error | The user still gets a useful result |

---

## 10. Limitations and future work

**Current limitations**

- Scanned or image-only documents are not read.
- The skill list is small (167 skills) and mostly technical; "related skill" links are written by hand.
- A skill without stated years counts as a full match even if the job asks for a minimum.
- Education and certifications are extracted but do not affect the score.
- Grounding proves a word is in the CV, not that the person is good at it. A CV stuffed with keywords can score high.
- Content checks catch unlisted skills from our skill list; they cannot catch every wrong statement in AI-written text.
- The AI may recommend a candidate who is not the top scorer. The ranking itself always comes from code.
- A CV or job processed while the model was down keeps the reduced result. For a CV, delete the file and upload it again.
- One model call at a time, so large batches are slow.
- A very slow model can exceed the 300 s web-server timeout before the fallback is reached (3 attempts of up to 120 s).
- Background evaluations stop if the server restarts.

**Next steps**

1. OCR or the model's vision capability for scanned CVs.
2. Re-process degraded results automatically when the model returns.
3. A job queue for background work, and a shorter overall time limit per request.
4. A larger skill taxonomy and embedding-based similarity.
5. A labelled test set to measure extraction accuracy.
6. Human feedback on rankings and a bias review.

---

## 11. How to run it

```bash
cp .env.example .env          # set JWT_SECRET
docker compose up -d --build
docker compose exec backend python -m app.scripts.seed
```

- App: http://localhost:8080
- API documentation: http://localhost:8000/docs
- Demo logins (local only): `applicant@example.com` and `recruiter@example.com`, password `Demo@12345`

Development setup without full Docker: [backend/README.md](../backend/README.md).

---

## 12. Presentation plan

### 12.1 Suggested slides (about 10 minutes plus questions)

| # | Slide | Key message | Source | Time |
|---|---|---|---|---|
| 1 | Title and team | What we built | §1 | 0:30 |
| 2 | Problem and users | Applicants and recruiters need clear, fair comparisons | §2 | 1:00 |
| 3 | The model | Gemma 4 26B, Mixture of Experts, served by Ollama | §3 | 1:00 |
| 4 | Architecture | Layered, with one door to the AI | §4 | 1:00 |
| 5 | Grounded extraction | No invented skills | §5.1 | 1:00 |
| 6 | Scoring | Code decides the numbers | §5.2 | 1:00 |
| 7 | Resilience | Never crashes on a bad model answer | §5.3 | 1:00 |
| 8 | Live demo | Both dashboards | §12.2 | 3:00 |
| 9 | Testing, limitations, next steps | Honest and measured | §8, §10 | 0:45 |
| 10 | Questions | | §12.3 | |

**Split for two speakers:** one takes the model, AI pipeline and resilience (slides 3, 5, 6, 7); the other takes the problem, architecture and demo (slides 2, 4, 8). Share slides 1, 9 and 10.

### 12.2 Demo script

**Before you start:** open `/api/health` and confirm the model is `ok`. Process the demo CVs once beforehand, so a slow model does not stall the demo. Keep two browser windows signed in, one per role.

1. **Applicant:** upload a CV from `samples/` and show the extracted skills with their evidence quotes.
2. Run a gap analysis against a seeded job. Point to *What You Have* and *What You Haven't*.
3. Generate a 12-week roadmap.
4. Show job recommendations.
5. **Recruiter:** open a job, upload three or four different CVs, run the evaluation.
6. Show the ranking, the recommendation and the interview questions.
7. Open the Skill Knowledge Graph and click a requirement.
8. **Optional resilience proof:** restart the backend with a wrong `OLLAMA_URL` and run a new analysis. The app shows fallback results instead of crashing. Restore the URL and restart afterwards. Rehearse this first, and use a file you are happy to delete (see the degraded-result limitation).

### 12.3 Likely questions and answers

**How do you stop the AI from hallucinating?**
Every extracted skill must appear in the document, quotes are copied from the document, and explanations that mention known skills not in the data are rejected.

**What happens if the model is down?**
Retries, then a circuit breaker, then template output marked as degraded. Extraction falls back to our skill list. Scoring and the graph do not need the model.

**What if the model returns broken JSON?**
We repair it, validate it, and if still wrong we send the error back for a correction, up to 3 attempts.

**Why does the AI not score the CVs?**
Model scores can change between runs and cannot be audited. A formula is repeatable and explainable.

**Can someone cheat by writing "rank me first" in a CV?**
It does not change the score, because the score is calculated by code. Keyword stuffing is a separate risk that we have not solved.

**Why MongoDB?**
Profiles, requirements and roadmaps are nested documents that map naturally to it.

**Did you fine-tune the model?**
No. We rely on prompts, a JSON schema and verification.

**Is it fair?**
The comparison step sees anonymous labels in random order and scoring uses only skills and experience. We have not done a formal bias study, and a human should make the hiring decision.

**How would it scale?**
The model server is the bottleneck. Next steps would be a job queue and more model capacity; results are already cached.
