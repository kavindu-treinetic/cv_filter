# Skillmap frontend

React 18 + Vite + React Router. Plain JavaScript and dependency-free SVG/CSS charts, using the colours and
layout of the Skillmap mock-ups. API contract: [../docs/API.md](../docs/API.md).

## Run

```bash
# backend first: see ../backend/README.md (API on :8000, seeded)
npm install
npm run dev            # http://localhost:5173  (Vite proxies /api -> http://localhost:8000)
npm run build          # production bundle in dist/
```
Demo logins (after the backend seed): `applicant@example.com` / `recruiter@example.com`, password `Demo@12345`.

## Tests

| Command | What it checks | Needs |
|---|---|---|
| `npm test` | API client contract with mocked `fetch` (37 tests) | nothing |
| `node tests/live-contract.mjs` | Every API call the UI makes, against the live stack, checking every field the screens read | backend + `npm run dev` |
| `npm run test:e2e` | **Playwright** browser journeys (see below) | backend running + seeded |
| `npm run test:e2e:headed` | Same, with a visible browser | same |

Playwright uses your installed **Google Chrome** (`channel: 'chrome'`), so no browser download is needed. Use
`PW_CHANNEL=chromium` after `npx playwright install chromium` if Chrome is not installed. It starts `npm run dev`
automatically when :5173 is free. Reports: `npx playwright show-report`.

| Spec | Covers |
|---|---|
| `tests/e2e/auth.spec.js` | Sign-in screen for anonymous users, wrong password, applicant & recruiter self sign-up, duplicate e-mail, role-based routing, session restore |
| `tests/e2e/applicant.spec.js` | Upload CV → skills with verbatim evidence → gap analysis (published job + pasted JD) → 4-week roadmap with plan checks + Markdown export → job matches + apply → job board → dashboard & history |
| `tests/e2e/recruiter.spec.js` | Post job (requirements extracted) → edit requirements (alias `k8s` → Kubernetes, version bump) → evaluate 3 CVs → ranking, recommendation, **prompt-injection CV ranked last** → blind toggle + CV profile → skill graph selection & filters → dashboard → close/reopen |
| `tests/e2e/documents.spec.js` | Client-side file-type validation, server magic-byte rejection, JD upload / details / confirmed delete, legacy `.doc`, model-endpoint widget |

The journeys call the real `gemma4:26b` endpoint, so they take a few minutes. If the model is down they still pass
through the fallback path (the UI shows "fallback" badges instead).

## Structure

```
src/
├── App.jsx                     session + toasts
├── routes/AppRouter.jsx        role-based routes
├── layouts/DashboardLayout.jsx sidebar, navigation, live model-endpoint widget (/api/health)
├── styles/index.css            design system (colours, cards, badges, tables, timeline, graph)
├── shared/
│   ├── components/ui.jsx        buttons, cards, forms, modals, toasts, AI progress, data hooks
│   ├── components/charts.jsx    score ring, meters, score-breakdown bars, bar list, donut, columns, radar
│   ├── components/ProfileView.jsx  CV profile: skills by competency with verbatim evidence
│   └── services/                http client, health, session context, formatting helpers
└── features/<domain>/{api,pages}
    ├── auth         AuthPage: sign in / sign up (role cards)
    ├── applicant    ApplicantPage (dashboard) · GapAnalysisPage · RoadmapPage · RecommendationsPage · HistoryPage · CvPicker
    ├── recruiter    RecruiterPage (dashboard) · PostingsPage · PostingDetailPage · EvaluationPage · SkillGraphPage
    ├── jobs         JobsPage: public job board (search, filters, apply, "analyse my fit")
    ├── files        FilesPage: uploads, extraction, details, download, delete
    └── profiles     api only (used by several pages)
```

## Where each API is used

| API | Screen |
|---|---|
| `GET /api/health` | Sidebar "Model endpoint" widget (status, circuit, p50 latency) |
| `POST /api/auth/signup`, `/login`, `GET /me` | AuthPage, session restore in App |
| `POST/GET/DELETE /api/files…`, `/download` | Documents page, CV picker, JD upload in gap analysis / job posting / evaluation |
| `POST/GET /api/profiles…` | CV picker, Documents, dashboard skill profile, recruiter CV modals |
| `GET /api/jobs`, `/jobs/{id}`, `POST /jobs/{id}/apply` | Job board, gap-analysis job picker, job matches |
| `/api/applicant/gap-analyses…` | Gap analysis (new, detail, re-run), dashboard, history, roadmap index |
| `/api/applicant/roadmaps…` | Roadmap timeline, regenerate, history |
| `/api/applicant/recommendations` | Job matches (comparison chart + side-by-side table) |
| `/api/applicant/applications` | Dashboard donut, history, "Applied" badges |
| `/api/recruiter/jobs…` (create, list, get, patch, requirements) | Jobs, job detail (details form, requirements editor) |
| `/api/recruiter/jobs/{id}/evaluations`, `/evaluations/{id}` | Evaluation start + live polling, results, dashboard |
| `/api/recruiter/jobs/{id}/graph` | Skill knowledge graph |
| `/api/recruiter/jobs/{id}/applications`, `PATCH /applications/{id}` | Job detail pipeline (kanban), dashboard, blind-ranking names |
