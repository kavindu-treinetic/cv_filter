# Career Intelligence frontend
React / Vite, feature-based JavaScript structure. Uses the provided backend without changes. No mock API is used by the application.

## Run
1. Place this `frontend` directory beside the existing `backend` directory. Configure and start the backend using its README (MongoDB and company Ollama endpoint required). API default: http://localhost:8000.
2. `cd frontend`, `npm install`, `npm run dev`. Open http://localhost:5173.
3. Optional: copy `.env.example` to `.env` and set `VITE_API_BASE_URL` for a remote API; configure backend CORS accordingly. The default Vite dev proxy forwards `/api` to localhost:8000. Production hosting needs an equivalent reverse proxy or the environment variable at build time, and SPA history fallback.
4. `npm test` runs dependency-free mocked fetch contract tests; `npm run build` compiles production assets after dependency installation.

## Flow
Sign up as a recruiter (company required), create a job, upload CVs and start an evaluation. Polling checks queued/running evaluations, then displays ranking and graph. Sign up as a separate applicant, upload a CV, analyze against a pasted/uploaded JD or public job, and generate a roadmap. Documents page manages files and extracted profiles; job board browses and applies. Health panel displays backend service state. Auth token is kept in sessionStorage. No LLM credentials in frontend.

## Verification status
All 34 controller endpoints have frontend API wrappers and UI entry points (auth/me runs when restoring a session). The tests exercise request method/path/body and envelope handling with mocked fetch, not live backend. Live tests and production build could not run in the sandbox: npm registry DNS failed; backend import fails on missing json_repair and pymongo is absent; MongoDB and company model are not available/configured here. No claim of live integration success. Run the browser workflow above on the team machine and inspect Network for actual responses. Use synthetic CVs.

## Architecture
`features/<domain>/api` owns domain calls; `features/<domain>/pages` owns workspace screens; `shared/services/http.js` owns bearer authentication and envelope parsing; `shared/components` owns reusable controls; `routes` owns route selection; `layouts` owns navigation and health. SVG graph avoids an additional dependency. Score values are shown as returned by the backend (0–100); coverage and experience fit are ratios (0–1).
