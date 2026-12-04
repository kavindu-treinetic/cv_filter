# API Guide for the Frontend

> Base URL (dev): `http://localhost:8000` · Interactive docs: **http://localhost:8000/docs** (try every endpoint there)
> Backend setup: [../backend/README.md](../backend/README.md) · Data model: [DATABASE.md](DATABASE.md)

This guide covers everything needed to build the React frontend: conventions, auth, the screen-by-screen
flows, every endpoint with real example payloads, and copy-paste TypeScript types.

---

## 1. Conventions

### 1.1 Response envelope
Every JSON response has the same shape:

```json
{ "data": { }, "degraded": false, "warnings": [] }
```

| Field | Meaning | What the UI should do |
|---|---|---|
| `data` | The payload described per endpoint | Render it |
| `degraded` | `true` = the AI part failed and the backend used deterministic templates instead | Show a small banner: "AI assistant unavailable, showing standard results". The data is still valid. |
| `warnings` | Human-readable notes (e.g. "3 AI-suggested terms were discarded because they do not appear in the CV") | Show as an info list / toast |

### 1.2 Errors
Non-2xx responses always look like this:

```json
{ "error": { "code": "FILE_TYPE_NOT_ALLOWED", "message": "Only .pdf, .doc and .docx files are accepted", "details": null } }
```

Show `error.message` to the user and switch on `error.code` for logic. Validation errors (422) put the
per-field problems in `details`:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed",
             "details": [ { "field": "password", "message": "String should have at least 8 characters" } ] } }
```

| HTTP | `error.code` examples | Typical cause |
|---|---|---|
| 401 | `NOT_AUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS` | No/expired token → redirect to login |
| 403 | `WRONG_ROLE` | Applicant calling a recruiter endpoint or vice versa |
| 404 | `NOT_FOUND` | Unknown id **or** a resource that belongs to someone else |
| 409 | `EMAIL_TAKEN`, `ALREADY_APPLIED` | Duplicate |
| 413 | `PAYLOAD_TOO_LARGE` | File > 5 MB |
| 415 | `FILE_TYPE_NOT_ALLOWED`, `FILE_CONTENT_MISMATCH`, `EMPTY_FILE`, `FILE_UNREADABLE`, `DOC_CONVERTER_UNAVAILABLE` | Bad upload |
| 422 | `VALIDATION_ERROR`, `VALIDATION_FAILED`, `NOT_A_CV`, `NOT_A_JD`, `NO_TEXT_LAYER`, `JOB_CLOSED`, `NO_CANDIDATES`, `INVALID_SKILL` | Bad input / unreadable document |
| 500 | `INTERNAL_ERROR` | Bug; never caused by the LLM |
| 503 | (health only) | MongoDB down |

### 1.3 Other rules
- **Auth header:** `Authorization: Bearer <access_token>` on every endpoint except `POST /api/auth/signup`,
  `POST /api/auth/login`, `GET /api/health`.
- **IDs** are 24-char hex strings. **Dates** are ISO-8601 UTC (`2026-12-04T06:10:11.123000Z`).
- **Slow endpoints (they call the LLM):** `POST /api/profiles`, `POST /api/recruiter/jobs`,
  `POST /api/applicant/gap-analyses`, `POST /api/applicant/roadmaps`, `POST /api/applicant/recommendations`.
  These usually take 2–20 s, but can take up to ~2 min when the shared LLM server is busy. **Set the HTTP
  client timeout to 180 s** and show a spinner. Results are cached, so repeating the call is fast.
- **Long-running:** multi-CV evaluation returns `202` immediately; poll it (see §5.4).
- **CORS:** the dev server origins `http://localhost:5173`, `:3000` and `:8080` are allowed (configurable via `CORS_ORIGINS`).
- Scores are `0–100` (`score`). Coverages and fits are `0–1` (`must_have_coverage`, `experience_fit`, …); multiply by 100 for %.

---

## 2. Authentication

Both roles **sign themselves up**. Signup returns a token straight away (no separate login needed).

```
POST /api/auth/signup   { email, password, full_name, role: "applicant" | "recruiter", company_name? }
POST /api/auth/login    { email, password }
GET  /api/auth/me
```

- `password`: 8–72 characters. `company_name` is **required when `role` = `recruiter`** (ignored for applicants).
- Token lifetime: `expires_in` seconds (8 h by default). On any `401`, clear the token and go to login.
- Store `{access_token, user}` (e.g. localStorage) and route by `user.role`.

**Response** (`201` for signup, `200` for login):
```json
{
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "token_type": "bearer",
    "expires_in": 28800,
    "user": {
      "id": "6750a1f2c3d4e5f6a7b8c9d0",
      "email": "applicant@example.com",
      "role": "applicant",
      "full_name": "Demo Applicant",
      "company_name": null,
      "created_at": "2026-12-04T06:10:11.123000Z"
    }
  },
  "degraded": false,
  "warnings": []
}
```

Demo accounts (after `python -m app.scripts.seed`): `applicant@example.com` / `recruiter@example.com`, password `Demo@12345`.

---

## 3. Screen flows

### Applicant
```
Upload CV ──► POST /api/files (kind=cv) ──► POST /api/profiles {file_id} ──► show skills + evidence
                                                         │ profile_id
        ┌────────────────────────────────────────────────┼──────────────────────────────────────┐
        ▼                                                ▼                                      ▼
Job recommendations                           Gap analysis                                Browse jobs
POST /api/applicant/recommendations           POST /api/applicant/gap-analyses            GET /api/jobs?q=
  {profile_id}                                  {profile_id, job_id | jd_text | jd_file_id}  └► POST /api/jobs/{id}/apply
  └► "Analyze gap" button ───────────────────►    │ gap_analysis_id
                                                  ▼
                                        Roadmap: POST /api/applicant/roadmaps
                                          {gap_analysis_id, timeframe_weeks, hours_per_week}
```

### Recruiter
```
Create job ──► POST /api/recruiter/jobs {description | jd_file_id} ──► review/edit requirements
                                                                         PUT /api/recruiter/jobs/{id}/requirements
Upload CVs ──► POST /api/files (kind=cv) × N  → file_ids
Evaluate  ──► POST /api/recruiter/jobs/{id}/evaluations {file_ids, include_applicants}  → 202 {id}
          ──► poll GET /api/recruiter/evaluations/{id} every 2 s until status = done | failed
          ──► ranking table + recommendation panel
Graph     ──► GET /api/recruiter/jobs/{id}/graph?evaluation_id=...
Applicants──► GET /api/recruiter/jobs/{id}/applications → PATCH /api/recruiter/applications/{id}
```

---

## 4. Endpoint reference: shared

### `GET /api/health` (public)
Use it for the global "AI status" indicator (poll every ~30 s).
```json
{
  "data": {
    "api": "ok",
    "mongo": "ok",
    "llm": "ok",
    "model": "gemma4:26b",
    "llm_latency_p50_ms": 3853,
    "llm_circuit": "closed",
    "llm_calls_last_hour": { "ok": 12, "recovered": 1 },
    "doc_support": true
  },
  "degraded": false,
  "warnings": []
}
```
`llm`: `ok` | `degraded` (recent failures) | `down` (unreachable or circuit open → expect `degraded: true` responses).
`llm_latency_p50_ms`: median LLM call time over the last hour (`null` if no calls), handy for the "model endpoint" widget.
`doc_support: false` means `.doc` uploads will be rejected by this server (pdf/docx still work).

### Files

#### `POST /api/files`: upload a CV or JD
`multipart/form-data` with fields `file` (the file) and `kind` (`cv` | `jd`). Accepts **.pdf, .doc, .docx**, max **5 MB**.
Uploading the exact same file again returns the existing record (no duplicate).

```ts
const form = new FormData();
form.append("file", fileInput.files[0]);
form.append("kind", "cv");
await api.post("/api/files", form);           // let the browser set the multipart Content-Type
```
`201` →
```json
{ "data": { "id": "6750a2...", "kind": "cv", "original_name": "my_cv.pdf",
            "mime_type": "application/pdf", "size_bytes": 48211, "created_at": "2026-12-04T06:12:00Z" },
  "degraded": false, "warnings": [] }
```

| Endpoint | Description |
|---|---|
| `GET /api/files?kind=cv` | My files (`kind` optional) → `FileInfo[]` |
| `GET /api/files/{id}` | Metadata → `FileInfo` |
| `GET /api/files/{id}/download` | The original file (binary; fetch with the auth header and use `blob()`) |
| `DELETE /api/files/{id}` | Deletes the file **and everything derived from it** (profile, scores, gap analyses, roadmaps, applications) → `{message}` |

### Profiles (the extracted, anonymised CV)

#### `POST /api/profiles`: extract a profile from an uploaded CV ⏳ slow
Body: `{ "file_id": "..." }`. Cached per file: calling it again returns the same profile instantly.

`201` →
```json
{
  "data": {
    "id": "6750a3...",
    "file_id": "6750a2...",
    "source": "applicant",
    "label": "Candidate 7F3A2",
    "status": "ready",
    "skills": [
      { "key": "java", "name": "Java", "raw": "Java", "category": "Programming Languages",
        "years": 7.0, "evidence": "Java (7 years), Spring Boot, Microservices, PostgreSQL",
        "sources": ["taxonomy", "llm"], "mentions": 3 },
      { "key": "kubernetes", "name": "Kubernetes", "raw": "Kubernetes", "category": "Cloud & DevOps",
        "years": null, "evidence": "Containerised services with Docker and deployed them to Kubernetes on AWS",
        "sources": ["taxonomy", "llm"], "mentions": 2 }
    ],
    "total_years_experience": 7.8,
    "job_titles": ["Senior Software Engineer", "Software Engineer"],
    "highest_education": { "level": "bachelor", "field": "Computer Science" },
    "certifications": ["AWS Certified Developer - Associate"],
    "created_at": "2026-12-04T06:12:30Z"
  },
  "degraded": false,
  "warnings": ["1 AI-suggested term(s) were discarded because they do not appear in the CV."]
}
```
- `evidence` is **always a verbatim quote from the CV**, so show it as a tooltip on each skill chip.
- `sources`: `taxonomy` = found by the built-in skill list, `llm` = found by the AI (and verified in the text).
- `years` is only set when the CV states it. `total_years_experience` is `null` when no dates could be verified.
- `status: "degraded"` (and `degraded: true`) = AI unavailable, so only built-in-list skills were found.
- The profile deliberately contains **no name / email / phone**: `label` is the anonymous display name.

| Endpoint | Description |
|---|---|
| `GET /api/profiles` | My profiles → `ProfileSummary[]` (`id, file_id, file_name, label, status, skill_count, total_years_experience, created_at`). `file_name` is the original upload name, so show it in CV pickers |
| `GET /api/profiles/{id}` | Profile detail (owner, or a recruiter whose job this applicant applied to) |

### Jobs (browse)

#### `GET /api/jobs?q=&page=1&size=20`
Open public jobs, newest first. `q` searches title, company and skill names.
```json
{
  "data": {
    "items": [
      {
        "id": "6750b0...", "visibility": "public", "title": "Senior Java Backend Engineer",
        "company": "Nimbus Fintech", "location": "Colombo", "employment_type": "full_time",
        "description": "Senior Java Backend Engineer - Nimbus Fintech\n\nDesign and build ...",
        "seniority": "senior", "min_total_years": 5.0,
        "requirements": [
          { "key": "java", "name": "Java", "category": "Programming Languages",
            "importance": "must_have", "min_years": null, "weight": 2.0 },
          { "key": "apache kafka", "name": "Apache Kafka", "category": "Data Engineering & Analytics",
            "importance": "nice_to_have", "min_years": null, "weight": 1.0 }
        ],
        "status": "open", "version": 1,
        "created_at": "2026-12-04T06:00:00Z", "updated_at": "2026-12-04T06:00:00Z"
      }
    ],
    "total": 15, "page": 1, "size": 20
  },
  "degraded": false, "warnings": []
}
```
`GET /api/jobs/{id}` → one `Job` (public jobs, or your own private pasted JD).

---

## 5. Endpoint reference: applicant (`role = applicant`)

### 5.1 `POST /api/applicant/gap-analyses`: "What You Have" vs "What You Haven't" ⏳
Body: `profile_id` plus **exactly one** of:
```json
{ "profile_id": "...", "job_id": "..." }                // an existing posting
{ "profile_id": "...", "jd_text": "We are hiring ..." }   // pasted JD (min 30 chars)
{ "profile_id": "...", "jd_file_id": "..." }              // uploaded file with kind=jd
```
`201` →
```json
{
  "data": {
    "id": "6750c1...",
    "profile_id": "6750a3...",
    "job": { "id": "6750b0...", "title": "Senior Java Backend Engineer", "company": "Nimbus Fintech",
             "location": "Colombo", "employment_type": "full_time", "seniority": "senior" },
    "match": {
      "score": 88.8, "must_have_coverage": 1.0, "nice_to_have_coverage": 0.333, "experience_fit": 1.0,
      "breakdown": {
        "must_have": 58.3, "must_have_max": 58.3, "nice_to_have": 5.5, "nice_to_have_max": 16.7,
        "experience": 25.0, "experience_max": 25.0, "penalty": 0.0,
        "must_have_matched": 7, "must_have_total": 7, "nice_to_have_matched": 1, "nice_to_have_total": 3
      }
    },
    "have": [
      { "requirement_key": "spring boot", "requirement_name": "Spring Boot", "importance": "must_have",
        "min_years": null, "status": "match", "reason_code": "exact",
        "cv_skill_key": "spring boot", "cv_skill_name": "Spring Boot",
        "evidence": "Built Spring Boot microservices processing 2M transactions/day on PostgreSQL",
        "explanation": "You built Spring Boot microservices at scale, which matches this core requirement." }
    ],
    "have_not": [
      { "requirement_key": "terraform", "requirement_name": "Terraform", "importance": "nice_to_have",
        "min_years": null, "status": "missing", "reason_code": "absent",
        "cv_skill_key": null, "cv_skill_name": null, "evidence": null,
        "explanation": "Terraform is not shown in your CV; it is used here to manage cloud infrastructure." }
    ],
    "summary": "You are a strong match for this role ...",
    "degraded": false,
    "created_at": "2026-12-04T06:15:00Z"
  },
  "degraded": false, "warnings": []
}
```
- `have` = `match` + `partial` items; `have_not` = `missing` + `partial` items (a **partial** item appears in
  both columns: something is there, something is lacking). `have_not` is sorted must-have first.
- `status`: `match` ✅ · `partial` 🟡 · `missing` ❌.
- `reason_code`: `exact` · `related` (CV has a related skill, `cv_skill_name` tells which, e.g. Docker for
  Kubernetes) · `years_below_min` (has it, fewer years than `min_years`) · `absent`.
- Same CV + same job again returns the cached analysis instantly.
- **`breakdown`** (also on recommendations and evaluation rankings) explains the score in points:
  `must_have + nice_to_have + experience = score`. `*_max` is the most each part could give for this job,
  and `penalty` is what the "fewer than half the must-haves" rule removed. Use it for stacked bars
  ("Must-have 58/58 · Nice 5/17 · Experience 25/25") and for "7 / 7 must-haves" counts.

`GET /api/applicant/gap-analyses` → list `{id, job, score, degraded, created_at}` · `GET /api/applicant/gap-analyses/{id}` → detail.

### 5.2 `POST /api/applicant/roadmaps`: upskilling roadmap ⏳
```json
{ "gap_analysis_id": "6750c1...", "timeframe_weeks": 12, "hours_per_week": 8 }
```
`timeframe_weeks` 1–52 (UI presets: 4 = 1 month, 12 = 3 months, 26 = 6 months). `hours_per_week` 1–40 (default 10).

`201` →
```json
{
  "data": {
    "id": "6750d2...",
    "gap_analysis_id": "6750c1...",
    "job_title": "Senior Java Backend Engineer",
    "timeframe_weeks": 12,
    "hours_per_week": 8,
    "phases": [
      { "week_start": 1, "week_end": 2,
        "focus_skills": [ { "key": "terraform", "name": "Terraform" } ],
        "objectives": ["Understand Terraform state, providers and modules"],
        "activities": ["Work through the official Terraform tutorials", "Complete a hands-on lab provisioning AWS resources"],
        "project": "Provision a VPC and an EC2 instance with Terraform",
        "milestone": "You can create and destroy an environment with terraform apply/destroy" }
    ],
    "degraded": false,
    "created_at": "2026-12-04T06:20:00Z"
  },
  "degraded": false, "warnings": []
}
```
Phases always cover weeks `1..timeframe_weeks` without gaps (1-week phases up to 4 weeks, 2-week up to 12,
4-week beyond). Render as a vertical timeline.

`GET /api/applicant/roadmaps` → list `{id, gap_analysis_id, timeframe_weeks, hours_per_week, degraded, created_at}` · `GET /api/applicant/roadmaps/{id}` → detail.

### 5.3 `POST /api/applicant/recommendations`: jobs that fit my CV ⏳
```json
{ "profile_id": "6750a3...", "limit": 10 }
```
`200` →
```json
{
  "data": {
    "profile_id": "6750a3...",
    "items": [
      {
        "job": { "id": "6750b0...", "title": "Senior Java Backend Engineer", "company": "Nimbus Fintech",
                 "location": "Colombo", "employment_type": "full_time", "seniority": "senior" },
        "match_id": "6750e3...",
        "score": 88.8,
        "must_have_coverage": 1.0,
        "experience_fit": 1.0,
        "breakdown": { "must_have": 58.3, "must_have_max": 58.3, "nice_to_have": 5.5, "nice_to_have_max": 16.7, "experience": 25.0, "experience_max": 25.0, "penalty": 0.0, "must_have_matched": 7, "must_have_total": 7, "nice_to_have_matched": 2, "nice_to_have_total": 3 },
        "matched_skills": ["Java", "Spring Boot", "Microservices", "PostgreSQL", "Docker", "REST APIs", "Apache Kafka", "AWS"],
        "partial_skills": [],
        "missing_skills": ["Kubernetes"],
        "explanation": "You match every must-have skill for this role, including Java and Spring Boot ..."
      }
    ]
  },
  "degraded": false, "warnings": []
}
```
- Sorted by `score` (best first). Only jobs sharing at least one skill with the CV are returned.
- `explanation` is filled for the top 5 (others `null`).
- Card actions: **Analyze gap** → `POST /api/applicant/gap-analyses {profile_id, job_id: item.job.id}`;
  **Apply** → `POST /api/jobs/{job.id}/apply`.

### 5.4 Applications
| Endpoint | Description |
|---|---|
| `POST /api/jobs/{job_id}/apply` `{profile_id}` | Apply with a profile → `201 {id, job, profile_id, status, created_at}`; `409 ALREADY_APPLIED`, `422 JOB_CLOSED` |
| `GET /api/applicant/applications` | My applications → `[{id, job, profile_id, status, created_at}]`; `status`: `submitted` \| `shortlisted` \| `rejected` |

---

## 6. Endpoint reference: recruiter (`role = recruiter`)

### 6.1 Jobs
#### `POST /api/recruiter/jobs` ⏳
```json
{ "description": "Senior Java Backend Engineer\n\nRequirements:\n- 5+ years ...", "title": null,
  "company": null, "location": "Colombo", "employment_type": "full_time", "status": "open" }
```
Provide **exactly one** of `description` (30–15000 chars) or `jd_file_id` (uploaded with `kind=jd`).
`title` is extracted from the JD if omitted; `company` defaults to the recruiter's company.
Returns `201` with a `Job` (see §4). Show the extracted `requirements` for review.

| Endpoint | Description |
|---|---|
| `GET /api/recruiter/jobs` | My postings (open and closed) → `Job[]` |
| `GET /api/recruiter/jobs/{id}` | One of my jobs |
| `PATCH /api/recruiter/jobs/{id}` | Any of `{title, company, location, employment_type, seniority, min_total_years, status}` |
| `PUT /api/recruiter/jobs/{id}/requirements` | Replace requirements: `{ "requirements": [ { "name": "Kubernetes", "importance": "must_have", "min_years": 2, "weight": 3 } ] }`. Names are normalised (e.g. "k8s" → Kubernetes). `weight` optional (must 2 / nice 1). Bumps `version`, so scores are recomputed automatically. |

### 6.2 Multi-CV evaluation
#### `POST /api/recruiter/jobs/{job_id}/evaluations` → `202`
```json
{ "file_ids": ["...", "..."], "profile_ids": [], "include_applicants": false }
```
- `file_ids`: CVs uploaded by the recruiter (`POST /api/files kind=cv`), max 10. Extraction happens in the background.
- `profile_ids`: already-extracted profiles (yours, or applicants to this job).
- `include_applicants: true` adds everyone who applied to this job.

Returns the evaluation immediately with `status: "queued"`. **Poll** `GET /api/recruiter/evaluations/{id}`
every 2 s until `status` is `done` or `failed`; show `progress.done / progress.total`.

#### `GET /api/recruiter/evaluations/{id}`
```json
{
  "data": {
    "id": "6750f4...", "job_id": "6750b0...",
    "status": "done",
    "progress": { "done": 4, "total": 4 },
    "ranking": [
      { "rank": 1, "profile_id": "6750a3...", "label": "Candidate 1", "match_id": "6750e3...",
        "score": 88.8, "must_have_coverage": 1.0, "nice_to_have_coverage": 0.333, "experience_fit": 1.0,
        "total_years_experience": 7.8, "breakdown": { "must_have": 61.8, "must_have_max": 61.8, "...": "see §5.1" },
        "matched_skills": ["Java", "Spring Boot"], "partial_skills": [], "missing_skills": ["Terraform"] },
      { "rank": 2, "profile_id": "6750a4...", "label": "Candidate 2", "match_id": "6750e4...",
        "score": 52.5, "must_have_coverage": 0.5, "nice_to_have_coverage": 0.333, "experience_fit": 1.0,
        "total_years_experience": 5.9,
        "matched_skills": ["PostgreSQL", "Docker"], "partial_skills": ["Java"], "missing_skills": ["Kubernetes"] }
    ],
    "recommendation": {
      "profile_id": "6750a3...", "label": "Candidate 1",
      "runner_up_id": "6750a4...", "runner_up_label": "Candidate 2",
      "reasoning": "Candidate 1 covers every must-have requirement ...",
      "risks": ["No evidence of Terraform"],
      "interview_questions": ["How have you used Kubernetes in production?"]
    },
    "stale": false,
    "degraded": false,
    "warnings": [],
    "error": null,
    "created_at": "2026-12-04T06:30:00Z",
    "finished_at": "2026-12-04T06:31:10Z"
  },
  "degraded": false, "warnings": []
}
```
- Candidates are **anonymous** (`label`). Scores are computed by code from stored data, not by the LLM.
- `stale: true` = the job's requirements were edited after this run. The ranking is already recomputed,
  but `recommendation` text is from the old run, so offer a "Re-run" button.
- `status: "failed"` → show `error`. CVs that could not be read appear in `warnings`.

`GET /api/recruiter/jobs/{job_id}/evaluations` → `[{id, status, progress, candidate_count, created_at, finished_at}]`.

### 6.3 Skill Knowledge Graph
#### `GET /api/recruiter/jobs/{job_id}/graph?evaluation_id=&scope=relevant`
- `evaluation_id` optional: defaults to the latest finished evaluation, else the job's applicants.
- `scope`: `relevant` (default: only candidate skills that are required or related to the job) | `all`.

```json
{
  "data": {
    "job_id": "6750b0...", "evaluation_id": "6750f4...",
    "nodes": [
      { "id": "job:6750b0...", "type": "job", "label": "Senior Java Backend Engineer", "data": { "seniority": "senior" } },
      { "id": "skill:java", "type": "skill", "label": "Java",
        "data": { "key": "java", "category": "Programming Languages", "required": true, "held_by": 2, "met": true } },
      { "id": "domain:Programming Languages", "type": "domain", "label": "Programming Languages", "data": {} },
      { "id": "candidate:6750a3...", "type": "candidate", "label": "Candidate 1",
        "data": { "profile_id": "6750a3...", "score": 88.8, "must_have_coverage": 1.0, "total_years_experience": 7.8 } }
    ],
    "edges": [
      { "source": "job:6750b0...", "target": "skill:java", "type": "REQUIRES",
        "data": { "importance": "must_have", "weight": 2.0, "min_years": null, "met": true } },
      { "source": "candidate:6750a3...", "target": "skill:java", "type": "HAS_SKILL",
        "data": { "years": 7.0, "mentions": 3, "evidence": "Java (7 years), Spring Boot, ..." } },
      { "source": "skill:java", "target": "domain:Programming Languages", "type": "BELONGS_TO", "data": {} },
      { "source": "skill:docker", "target": "skill:kubernetes", "type": "RELATED_TO", "data": {} }
    ]
  },
  "degraded": false, "warnings": []
}
```
Rendering tips (react-force-graph-2d): `graphData={{ nodes, links: edges }}` works directly (`source`/`target`
are node ids). Suggested styling: colour by `type`; required skills with `data.met === false` in **red**;
`REQUIRES` edges thicker when `importance === "must_have"`; node size of skills = `held_by`.

### 6.4 Applicants
| Endpoint | Description |
|---|---|
| `GET /api/recruiter/jobs/{job_id}/applications` | Best score first: `[{id, profile_id, label, applicant: {full_name, email}, status, score, must_have_coverage, created_at}]`. Open the CV via `GET /api/profiles/{profile_id}`. |
| `PATCH /api/recruiter/applications/{id}` | `{ "status": "shortlisted" \| "rejected" \| "submitted" }` → `{id, status}` |

---

## 7. TypeScript types

```ts
// ---- envelope ----
export interface ApiResponse<T> { data: T; degraded: boolean; warnings: string[] }
export interface ApiError { error: { code: string; message: string; details?: unknown } }
export interface Page<T> { items: T[]; total: number; page: number; size: number }

// ---- auth ----
export type Role = "applicant" | "recruiter";
export interface User { id: string; email: string; role: Role; full_name: string; company_name: string | null; created_at: string }
export interface TokenResponse { access_token: string; token_type: "bearer"; expires_in: number; user: User }
export interface SignupRequest { email: string; password: string; full_name: string; role: Role; company_name?: string }

// ---- files & profiles ----
export type FileKind = "cv" | "jd";
export interface FileInfo { id: string; kind: FileKind; original_name: string; mime_type: string; size_bytes: number; created_at: string }
export interface ProfileSkill {
  key: string; name: string; raw: string; category: string; years: number | null;
  evidence: string; sources: ("taxonomy" | "llm")[]; mentions: number;
}
export type EducationLevel = "none" | "diploma" | "bachelor" | "master" | "phd";
export interface Profile {
  id: string; file_id: string; source: "applicant" | "recruiter_upload"; label: string;
  status: "processing" | "ready" | "degraded" | "failed";
  skills: ProfileSkill[]; total_years_experience: number | null; job_titles: string[];
  highest_education: { level: EducationLevel; field: string | null } | null;
  certifications: string[]; created_at: string;
}
export interface ProfileSummary { id: string; file_id: string; file_name: string | null; label: string; status: Profile["status"]; skill_count: number; total_years_experience: number | null; created_at: string }

// ---- jobs ----
export type Importance = "must_have" | "nice_to_have";
export type EmploymentType = "full_time" | "part_time" | "contract" | "internship";
export type Seniority = "intern" | "junior" | "mid" | "senior" | "lead";
export interface Requirement { key: string; name: string; category: string; importance: Importance; min_years: number | null; weight: number }
export interface Job {
  id: string; visibility: "public" | "private"; title: string; company: string | null; location: string | null;
  employment_type: EmploymentType | null; description: string; seniority: Seniority | null;
  min_total_years: number | null; requirements: Requirement[]; status: "open" | "closed"; version: number;
  created_at: string; updated_at: string;
}
export interface JobBrief { id: string; title: string; company: string | null; location: string | null; employment_type: EmploymentType | null; seniority: Seniority | null }
export interface CreateJobRequest { description?: string; jd_file_id?: string; title?: string; company?: string; location?: string; employment_type?: EmploymentType; status?: "open" | "closed" }
export interface RequirementInput { name: string; importance: Importance; min_years?: number | null; weight?: number | null }

// ---- matching / gap analysis ----
export type MatchStatus = "match" | "partial" | "missing";
export type ReasonCode = "exact" | "related" | "years_below_min" | "absent";
export interface ScoreBreakdown {
  must_have: number; must_have_max: number; nice_to_have: number; nice_to_have_max: number;
  experience: number; experience_max: number; penalty: number;
  must_have_matched: number; must_have_total: number; nice_to_have_matched: number; nice_to_have_total: number;
}
export interface MatchScore { score: number; must_have_coverage: number; nice_to_have_coverage: number; experience_fit: number; breakdown: ScoreBreakdown }
export interface GapItem {
  requirement_key: string; requirement_name: string; importance: Importance; min_years: number | null;
  status: MatchStatus; reason_code: ReasonCode; cv_skill_key: string | null; cv_skill_name: string | null;
  evidence: string | null; explanation: string;
}
export interface GapAnalysis {
  id: string; profile_id: string; job: JobBrief; match: MatchScore;
  have: GapItem[]; have_not: GapItem[]; summary: string; degraded: boolean; created_at: string;
}
export interface GapAnalysisSummary { id: string; job: JobBrief; score: number; degraded: boolean; created_at: string }

// ---- roadmap ----
export interface RoadmapPhase {
  week_start: number; week_end: number; focus_skills: { key: string; name: string }[];
  objectives: string[]; activities: string[]; project: string; milestone: string;
}
export interface Roadmap {
  id: string; gap_analysis_id: string; job_title: string; timeframe_weeks: number; hours_per_week: number;
  phases: RoadmapPhase[]; degraded: boolean; created_at: string;
}

// ---- recommendations ----
export interface RecommendedJob {
  job: JobBrief; match_id: string; score: number; must_have_coverage: number; experience_fit: number; breakdown: ScoreBreakdown;
  matched_skills: string[]; partial_skills: string[]; missing_skills: string[]; explanation: string | null;
}
export interface RecommendationResponse { profile_id: string; items: RecommendedJob[] }

// ---- applications ----
export type ApplicationStatus = "submitted" | "shortlisted" | "rejected";
export interface Application { id: string; job: JobBrief; profile_id: string; status: ApplicationStatus; created_at: string }
export interface JobApplication {
  id: string; profile_id: string; label: string; applicant: { full_name: string; email: string };
  status: ApplicationStatus; score: number | null; must_have_coverage: number | null; created_at: string;
}

// ---- evaluations ----
export type EvaluationStatus = "queued" | "running" | "done" | "failed";
export interface RankedCandidate {
  rank: number; profile_id: string; label: string; match_id: string; score: number;
  must_have_coverage: number; nice_to_have_coverage: number; experience_fit: number;
  total_years_experience: number | null; breakdown: ScoreBreakdown;
  matched_skills: string[]; partial_skills: string[]; missing_skills: string[];
}
export interface Evaluation {
  id: string; job_id: string; status: EvaluationStatus; progress: { done: number; total: number };
  ranking: RankedCandidate[];
  recommendation: {
    profile_id: string; label: string; runner_up_id: string | null; runner_up_label: string | null;
    reasoning: string; risks: string[]; interview_questions: string[];
  } | null;
  stale: boolean; degraded: boolean; warnings: string[]; error: string | null;
  created_at: string; finished_at: string | null;
}
export interface EvaluationSummary { id: string; status: EvaluationStatus; progress: { done: number; total: number }; candidate_count: number; created_at: string; finished_at: string | null }

// ---- graph ----
export interface GraphNode { id: string; type: "job" | "candidate" | "skill" | "domain"; label: string; data: Record<string, unknown> }
export interface GraphEdge { source: string; target: string; type: "REQUIRES" | "HAS_SKILL" | "BELONGS_TO" | "RELATED_TO"; data: Record<string, unknown> }
export interface Graph { job_id: string; evaluation_id: string | null; nodes: GraphNode[]; edges: GraphEdge[] }

// ---- health ----
export interface Health {
  api: "ok"; mongo: "ok" | "down"; llm: "ok" | "degraded" | "down"; model: string; llm_latency_p50_ms: number | null;
  llm_circuit: "closed" | "open" | "half_open"; llm_calls_last_hour: Record<string, number>; doc_support: boolean;
}
```

---

## 8. Integration snippets

### Axios client
```ts
import axios from "axios";

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? "", timeout: 180_000 });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem("token");
      window.location.href = "/login";
    }
    const message = err.response?.data?.error?.message ?? "Network error";
    return Promise.reject(Object.assign(err, { userMessage: message, code: err.response?.data?.error?.code }));
  },
);
```
With Vite, proxy `/api` to the backend instead of setting `VITE_API_URL`:
```ts
// vite.config.ts
server: { proxy: { "/api": "http://localhost:8000" } }
```

### Polling an evaluation
```ts
async function waitForEvaluation(id: string, onProgress: (e: Evaluation) => void): Promise<Evaluation> {
  for (;;) {
    const { data } = await api.get<ApiResponse<Evaluation>>(`/api/recruiter/evaluations/${id}`);
    onProgress(data.data);
    if (data.data.status === "done" || data.data.status === "failed") return data.data;
    await new Promise((r) => setTimeout(r, 2000));
  }
}
```

### Applicant "upload CV → profile" in one go
```ts
const file = await api.post<ApiResponse<FileInfo>>("/api/files", form);
const profile = await api.post<ApiResponse<Profile>>("/api/profiles", { file_id: file.data.data.id });
if (profile.data.degraded) showBanner("AI assistant unavailable, showing standard results");
profile.data.warnings.forEach(toastInfo);
```

---

## 9. Endpoint index

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/api/health` | public | |
| POST | `/api/auth/signup` | public | 201 |
| POST | `/api/auth/login` | public | |
| GET | `/api/auth/me` | any | |
| POST | `/api/files` | any | multipart, 201 |
| GET | `/api/files` | any | `?kind=` |
| GET | `/api/files/{id}` | any (owner) | |
| GET | `/api/files/{id}/download` | any (owner) | binary |
| DELETE | `/api/files/{id}` | any (owner) | cascades |
| POST | `/api/profiles` | any | ⏳ 201 |
| GET | `/api/profiles` | any | |
| GET | `/api/profiles/{id}` | owner / recruiter of applied job | |
| GET | `/api/jobs` | any | `?q=&page=&size=` |
| GET | `/api/jobs/{id}` | any | |
| POST | `/api/jobs/{id}/apply` | applicant | 201 |
| POST | `/api/applicant/gap-analyses` | applicant | ⏳ 201 |
| GET | `/api/applicant/gap-analyses` | applicant | |
| GET | `/api/applicant/gap-analyses/{id}` | applicant | |
| POST | `/api/applicant/roadmaps` | applicant | ⏳ 201 |
| GET | `/api/applicant/roadmaps` | applicant | |
| GET | `/api/applicant/roadmaps/{id}` | applicant | |
| POST | `/api/applicant/recommendations` | applicant | ⏳ |
| GET | `/api/applicant/applications` | applicant | |
| POST | `/api/recruiter/jobs` | recruiter | ⏳ 201 |
| GET | `/api/recruiter/jobs` | recruiter | |
| GET | `/api/recruiter/jobs/{id}` | recruiter | |
| PATCH | `/api/recruiter/jobs/{id}` | recruiter | |
| PUT | `/api/recruiter/jobs/{id}/requirements` | recruiter | |
| POST | `/api/recruiter/jobs/{id}/evaluations` | recruiter | 202, poll |
| GET | `/api/recruiter/jobs/{id}/evaluations` | recruiter | |
| GET | `/api/recruiter/evaluations/{id}` | recruiter | |
| GET | `/api/recruiter/jobs/{id}/graph` | recruiter | `?evaluation_id=&scope=` |
| GET | `/api/recruiter/jobs/{id}/applications` | recruiter | |
| PATCH | `/api/recruiter/applications/{id}` | recruiter | |
