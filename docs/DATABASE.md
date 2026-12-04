# MongoDB Schema Design

> Companion to [PLAN.md](PLAN.md). Read this first: every comparison and score in the platform is computed from the data described here, not from fresh LLM calls.

## 1. Design principles

1. **Store only what we need to compare candidates against jobs.** That means skills, years of experience, job titles, highest education and certifications. We **do not** store names, phone numbers, emails, addresses, dates of birth, photos, nationality, marital status or the full CV text in a profile.
2. **Extract once, compare many times.** A CV passes through the LLM once and becomes a compact `cv_profile`. Every later comparison (gap analysis, job recommendations, multi-candidate ranking) reads that profile from MongoDB.
3. **Scores are deterministic and stored.** `match_results` holds the score breakdown for one (profile, job) pair. Recruiter comparisons and applicant recommendations are plain MongoDB queries over this collection.
4. **Reference, don't copy.** Evaluations and applications store IDs that point to profiles and match results. They don't duplicate skills or scores.
5. **Raw text is never saved.** Parsed CV text lives in memory only during extraction. The original file stays on local disk (`./data/uploads`), so we can re-extract if the extractor version changes.
6. **Version everything that feeds a score.** `cv_profiles.extractor_version` and `jobs.version` tell us when a cached `match_result` is out of date.

## 2. Collections at a glance

| Collection | Purpose | Written by | Read by |
|---|---|---|---|
| `users` | Accounts and roles (applicant / recruiter) | Auth | Auth, ownership checks |
| `files` | Metadata for uploaded files (the file itself is on local disk) | Upload | Extraction, download |
| `cv_profiles` | Compact, anonymised, **grounded** skill profile from one CV | Extraction | Matching, graph, comparison |
| `jobs` | Job postings + structured requirements | Recruiter (or an applicant's private ad-hoc JD) | Matching, recommendations |
| `match_results` | Cached deterministic score: one profile × one job | Matching service | Recommendations, gap analysis, ranking |
| `gap_analyses` | LLM explanation layer on top of a match_result | Applicant | Applicant dashboard, roadmap |
| `roadmaps` | Time-bound upskilling plan | Applicant | Applicant dashboard |
| `evaluations` | Multi-CV evaluation run for a job (ranking + recommendation) | Recruiter | Recruiter dashboard |
| `applications` | Applicant applied to a job with a profile *(P1)* | Applicant | Recruiter candidate pool |
| `llm_calls` | LLM call metadata for resilience monitoring (no prompts, no content) | LLM gateway | Health/debug view |

Static reference data (the skill taxonomy and alias map) is a **JSON file in the repo** (`backend/app/ai/data/skill_taxonomy.json`), not a collection. It's read-only and versioned with the code.

```mermaid
erDiagram
    users ||--o{ files : uploads
    users ||--o{ jobs : "posts (recruiter)"
    files ||--|| cv_profiles : "extracted into"
    users ||--o{ cv_profiles : owns
    cv_profiles ||--o{ match_results : scored
    jobs ||--o{ match_results : scored
    match_results ||--o| gap_analyses : explained
    gap_analyses ||--o{ roadmaps : "planned from"
    jobs ||--o{ evaluations : evaluated
    evaluations }o--o{ cv_profiles : "ranks (ids)"
    jobs ||--o{ applications : receives
    cv_profiles ||--o{ applications : "submitted with"
```

## 3. Collection definitions

Types use MongoDB/BSON names. `ObjectId` references are noted as `→ collection`.

### 3.1 `users`

```js
{
  _id: ObjectId,
  email: String,            // lowercase, trimmed, UNIQUE
  password_hash: String,    // bcrypt; never returned by the API
  role: "applicant" | "recruiter",
  full_name: String,
  company_name: String | null,   // recruiters only
  created_at: Date
}
```
Indexes: `{ email: 1 }` unique.

### 3.2 `files`

```js
{
  _id: ObjectId,
  owner_id: ObjectId,          // → users
  kind: "cv" | "jd",
  original_name: String,       // shown in the UI only
  stored_name: String,         // "<uuid>.pdf"; the path is UPLOAD_DIR/stored_name
  mime_type: String,           // application/pdf | application/msword | ...docx
  size_bytes: Int32,           // max 5 MB
  sha256: String,              // dedupe + extraction cache key
  created_at: Date
}
```
Indexes: `{ owner_id: 1, created_at: -1 }`, `{ owner_id: 1, sha256: 1 }` unique (if the same user uploads the same file again, we reuse it).

### 3.3 `cv_profiles` (core of all comparisons)

```js
{
  _id: ObjectId,
  file_id: ObjectId,                 // → files
  owner_id: ObjectId,                // → users (applicant, or the recruiter who uploaded it)
  source: "applicant" | "recruiter_upload",
  label: String,                     // display label for anonymous comparison, e.g. "Candidate 3"
  extractor_version: Int32,          // bump when prompts/taxonomy change → re-extract
  status: "processing" | "ready" | "degraded" | "failed",
  // degraded = LLM unavailable, only taxonomy keywords (still grounded)
  // (extraction is synchronous today, so stored profiles are "ready" or "degraded")

  skills: [{
    key: String,          // canonical lowercase key, e.g. "kubernetes"
    name: String,         // display name, e.g. "Kubernetes"
    raw: String,          // exactly as written in the CV, e.g. "k8s"
    category: String,     // e.g. "Cloud & DevOps" (from taxonomy, else LLM)
    years: Double | null, // only if the CV states/implies it explicitly
    evidence: String,     // verbatim CV snippet, max 160 chars
    sources: ["taxonomy" | "llm"],
    mentions: Int32       // occurrence count in the CV text
  }],
  skill_keys: [String],   // = skills[].key; multikey index for fast job matching

  total_years_experience: Double | null,  // from non-overlapping date ranges
  job_titles: [String],                   // max 5 most recent, e.g. "Backend Engineer"
  highest_education: { level: "none"|"diploma"|"bachelor"|"master"|"phd", field: String | null } | null,
  certifications: [String],

  created_at: Date
}
```
Indexes: `{ file_id: 1, extractor_version: 1 }` unique, `{ owner_id: 1, created_at: -1 }`, `{ skill_keys: 1 }`.

**What's left out on purpose:** name, contact details, address, age/DOB, gender, photo, nationality, referees, full work history text, hobbies and the full CV text. None of them is needed to compare skills, and leaving them out also makes recruiter comparisons **blind by default** (candidates appear as `label`).

### 3.4 `jobs`

```js
{
  _id: ObjectId,
  created_by: ObjectId,             // → users
  visibility: "public" | "private", // public = recruiter posting (recommendable)
                                    // private = an applicant's own pasted JD for gap analysis
  title: String,
  company: String | null,
  location: String | null,
  employment_type: "full_time" | "part_time" | "contract" | "internship" | null,
  description: String,              // JD text, needed to show the posting (public data)
  seniority: "intern" | "junior" | "mid" | "senior" | "lead" | null,
  min_total_years: Double | null,

  requirements: [{
    key: String,           // canonical skill key (same vocabulary as cv_profiles.skills.key)
    name: String,
    category: String,
    importance: "must_have" | "nice_to_have",
    min_years: Double | null,
    weight: Double         // default must_have 2.0, nice_to_have 1.0; recruiter can edit
  }],
  requirement_keys: [String],  // = requirements[].key

  status: "open" | "closed",
  version: Int32,              // +1 whenever requirements change → stale match_results
  created_at: Date,
  updated_at: Date
}
```
Indexes: `{ visibility: 1, status: 1, created_at: -1 }`, `{ requirement_keys: 1 }`, `{ created_by: 1 }`, text index `{ title: "text", description: "text" }` (search box plus a fallback for recommendations).

### 3.5 `match_results` (all score comparisons read from here)

```js
{
  _id: ObjectId,
  profile_id: ObjectId,        // → cv_profiles
  job_id: ObjectId,            // → jobs
  profile_extractor_version: Int32,
  job_version: Int32,

  score: Double,               // 0–100, deterministic (formula in PLAN.md §6.3)
  must_have_coverage: Double,  // 0–1
  nice_to_have_coverage: Double,
  experience_fit: Double,      // 0–1

  items: [{
    requirement_key: String,
    status: "match" | "partial" | "missing",
    cv_skill_key: String | null,  // which CV skill satisfied it (refers into the profile)
    reason_code: "exact" | "related" | "years_below_min" | "absent"
    // related = the CV has a taxonomy-related skill (e.g. Docker for Kubernetes) -> partial
  }],
  explanation: String | null,  // short LLM "why this fits"; only for top recommendations, cached
  computed_at: Date
}
```
Indexes: `{ profile_id: 1, job_id: 1 }` unique (upsert), `{ job_id: 1, score: -1 }` (recruiter ranking), `{ profile_id: 1, score: -1 }` (applicant recommendations).

**Staleness rule:** a stored result is reused only if `profile_extractor_version` and `job_version` match the current values. Otherwise the matching service recomputes and upserts it. The computation is pure Python, so it takes milliseconds and never calls the LLM.

### 3.6 `gap_analyses`

```js
{
  _id: ObjectId,
  applicant_id: ObjectId,     // → users
  match_id: ObjectId,         // → match_results (statuses + score live there)
  summary: String,
  explanations: [{ requirement_key: String, text: String }],  // one per item, LLM
  degraded: Boolean,          // true → template explanations, no LLM
  created_at: Date
}
```
Indexes: `{ applicant_id: 1, created_at: -1 }`, `{ match_id: 1 }`.

### 3.7 `roadmaps`

```js
{
  _id: ObjectId,
  applicant_id: ObjectId,
  gap_analysis_id: ObjectId,
  timeframe_weeks: Int32,      // 4 … 52
  hours_per_week: Int32,       // 1 … 40
  phases: [{
    week_start: Int32, week_end: Int32,
    focus_skill_keys: [String],   // must be ⊆ missing/partial requirement keys
    objectives: [String],
    activities: [String],
    project: String,
    milestone: String
  }],
  degraded: Boolean,
  created_at: Date
}
```
Index: `{ applicant_id: 1, created_at: -1 }`.

### 3.8 `evaluations` (recruiter multi-CV runs)

```js
{
  _id: ObjectId,
  job_id: ObjectId,
  recruiter_id: ObjectId,
  job_version: Int32,               // job.version at run time -> API reports `stale` if requirements changed
  profile_ids: [ObjectId],          // candidates in this run
  status: "queued" | "running" | "done" | "failed",
  progress: { done: Int32, total: Int32 },
  ranking: [{ profile_id: ObjectId, match_id: ObjectId, rank: Int32, score: Double }],
  recommendation: {
    profile_id: ObjectId,
    runner_up_id: ObjectId | null,
    reasoning: String,
    risks: [String],
    interview_questions: [String]
  } | null,
  degraded: Boolean,
  warnings: [String],               // e.g. "A CV could not be processed (...)"
  error: String | null,
  created_at: Date, finished_at: Date | null
}
```
Indexes: `{ job_id: 1, created_at: -1 }`, `{ recruiter_id: 1 }`.

The ranking stores only IDs, rank and score. The full breakdown is always read from `match_results`, so there's a single source of truth.

**The Skill Knowledge Graph is not stored.** It's built on request from `jobs.requirements` plus the `cv_profiles.skills` of the candidates in an evaluation, using the taxonomy for skill-to-domain and related-skill links. It's cheap to compute and always current.

### 3.9 `applications` *(P1)*

```js
{ _id, job_id, applicant_id, profile_id, status: "submitted" | "shortlisted" | "rejected", created_at }
```
Index: `{ job_id: 1, applicant_id: 1 }` unique.

### 3.10 `llm_calls` (observability, auto-expires)

```js
{ _id, task: String, model: String, attempts: Int32, latency_ms: Int32,
  outcome: "ok" | "recovered" | "failed" | "circuit_open", error_code: String | null, created_at: Date }
// recovered = succeeded after a retry or a re-prompt; failed = caller fell back to a template
```
Index: `{ created_at: 1 }` with **TTL 7 days**. No prompts, no responses, no personal data.

## 4. Key queries

**Applicant job recommendations** (candidate retrieval; scoring happens in the service):
```js
db.jobs.find(
  { visibility: "public", status: "open", requirement_keys: { $in: profile.skill_keys } },
  { title: 1, company: 1, requirements: 1, min_total_years: 1, version: 1 }
).limit(200)
// → compute/upsert match_results → return top N from:
db.match_results.find({ profile_id }).sort({ score: -1 }).limit(10)
```

**Recruiter comparison** (all numbers come from the DB):
```js
db.match_results.aggregate([
  { $match: { job_id, profile_id: { $in: evaluation.profile_ids } } },
  { $sort: { score: -1, must_have_coverage: -1, experience_fit: -1 } },
  { $lookup: { from: "cv_profiles", localField: "profile_id", foreignField: "_id",
               pipeline: [{ $project: { label: 1, skills: 1, total_years_experience: 1, job_titles: 1 } }],
               as: "profile" } }
])
```

## 5. Data lifecycle

| Event | Effect |
|---|---|
| User deletes a CV file | Delete the file from disk, plus its `files` doc, `cv_profiles`, the `match_results` for that profile, and the dependent `gap_analyses`/`roadmaps` |
| Recruiter edits requirements | `jobs.version += 1`; match_results are recomputed lazily on next read |
| Extractor/prompt change | Bump `EXTRACTOR_VERSION`; profiles are re-extracted from the files on disk on next use |
| `llm_calls` | Expire after 7 days (TTL) |

## 6. Where indexes are created

`backend/app/db/indexes.py` runs `create_index` (idempotent) at application startup, so the same code path works under Docker Compose and without it.
