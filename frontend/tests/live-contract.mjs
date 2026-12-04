// Live contract check: uses the frontend's real API modules against the running stack
// (through the Vite dev proxy), sending the same request bodies the pages build and
// asserting every response field the pages read.
//
//   backend on :8000 (seeded), `npm run dev` on :5173, then:
//   node tests/live-contract.mjs            (override with BASE=http://host:port)
import { readFile } from 'node:fs/promises';
import { setToken } from '../src/shared/services/http.js';
import { auth } from '../src/features/auth/api/authApi.js';
import { files } from '../src/features/files/api/filesApi.js';
import { profiles } from '../src/features/profiles/api/profilesApi.js';
import { jobs } from '../src/features/jobs/api/jobsApi.js';
import { applicant } from '../src/features/applicant/api/applicantApi.js';
import { recruiter } from '../src/features/recruiter/api/recruiterApi.js';
import { health } from '../src/shared/services/health.js';

const BASE = process.env.BASE || 'http://localhost:5173';
const SAMPLES = new URL('../../samples/', import.meta.url);
const realFetch = globalThis.fetch;
globalThis.fetch = (path, opts) => realFetch(BASE + path, opts); // http.js uses relative URLs

let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('  MISMATCH:', msg); } };
const has = (obj, fields, where) => fields.forEach(f => check(obj && f.split('.').reduce((o, k) => o?.[k], obj) !== undefined, `${where} is missing '${f}'`));
async function step(name, fn) {
  const t = Date.now();
  try { const r = await fn(); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); return r; }
  catch (e) { failures++; console.log(`FAIL ${name}: ${e.message}`); return null; }
}
async function sampleFile(name) {
  const bytes = await readFile(new URL(name, SAMPLES));
  return new File([bytes], name);
}

// ---- health (DashboardLayout) ----
const h = await step('health', () => health());
has(h?.data, ['api', 'mongo', 'llm'], 'health');

// ---- auth (AuthPage sends FormData fields + role) ----
const stamp = Date.now();
const appSession = await step('signup applicant', () => auth.signup({ full_name: 'Live Applicant', email: `live.app.${stamp}@example.com`, password: 'Secret123!', role: 'applicant' }));
has(appSession?.data, ['access_token', 'user.role', 'user.full_name', 'user.email'], 'signup');
const recSession = await step('signup recruiter', () => auth.signup({ full_name: 'Live Recruiter', company_name: 'Live Co', email: `live.rec.${stamp}@example.com`, password: 'Secret123!', role: 'recruiter' }));
await step('login', () => auth.login({ email: `live.app.${stamp}@example.com`, password: 'Secret123!' }));

// ================= applicant =================
setToken(appSession.data.access_token);
const me = await step('me', () => auth.me());
has(me?.data, ['role', 'full_name', 'email'], 'me');

const up = await step('upload cv', async () => files.upload(await sampleFile('cv_strong_java_backend.pdf'), 'cv'));
has(up?.data, ['id', 'original_name', 'kind', 'size_bytes', 'mime_type', 'created_at'], 'file');
const prof = await step('extract profile (LLM)', () => profiles.create(up.data.id));
has(prof?.data, ['id', 'label', 'status', 'total_years_experience', 'skills'], 'profile');
has(prof?.data?.skills?.[0], ['key', 'name', 'evidence'], 'profile.skills[]');
const plist = await step('profiles list', () => profiles.list());
has(plist?.data?.[0], ['id', 'label', 'skill_count'], 'profiles list item');
await step('profile detail', () => profiles.detail(prof.data.id));
const flist = await step('files list', () => files.list('cv'));
has(flist?.data?.[0], ['id', 'original_name', 'kind', 'size_bytes'], 'files list item');
await step('file detail', () => files.detail(up.data.id));
const blob = await step('file download', () => files.download(up.data.id));
check(blob && blob.size > 0, 'download returned an empty blob');

const jl = await step('jobs list (ApplicantPage: no params)', () => jobs.list());
has(jl?.data, ['items', 'page', 'total', 'size'], 'jobs page');
has(jl?.data?.items?.[0], ['id', 'title', 'company', 'location'], 'job item');
const job = jl.data.items.find(j => j.title === 'Senior Java Backend Engineer') || jl.data.items[0];
const jd = await step('job detail', () => jobs.detail(job.id));
has(jd?.data, ['id', 'title', 'description', 'requirements'], 'job detail');
await step('jobs search (JobsPage)', () => jobs.list({ q: 'kafka', page: 1, size: 20 }));

const gap = await step('gap analysis vs published job (LLM)', () => applicant.gap({ profile_id: prof.data.id, job_id: job.id }));
has(gap?.data, ['id', 'job.title', 'match.score', 'match.must_have_coverage', 'match.experience_fit', 'summary', 'have', 'have_not'], 'gap');
for (const it of [...(gap?.data?.have || []), ...(gap?.data?.have_not || [])])
  has(it, ['requirement_key', 'requirement_name', 'status', 'importance', 'explanation'], 'gap item');
const jdText = 'Data Engineer\nRequirements:\n- 3+ years of experience\n- Python and SQL\n- Apache Spark and Airflow\nNice to have: Kafka';
await step('gap analysis vs pasted JD (LLM)', () => applicant.gap({ profile_id: prof.data.id, jd_text: jdText }));
const jdUp = await step('upload jd file', async () => files.upload(await sampleFile('jd_senior_java_backend.docx'), 'jd'));
await step('gap analysis vs JD file (LLM)', () => applicant.gap({ profile_id: prof.data.id, jd_file_id: jdUp.data.id }));
const gaps = await step('gap history', () => applicant.gaps());
has(gaps?.data?.[0], ['id', 'job.title', 'score'], 'gap history item');
await step('gap detail', () => applicant.gapDetail(gap.data.id));

const road = await step('roadmap 4 weeks (LLM)', () => applicant.roadmap({ gap_analysis_id: gap.data.id, timeframe_weeks: +'4', hours_per_week: +'10' }));
has(road?.data, ['timeframe_weeks', 'job_title', 'phases'], 'roadmap');
has(road?.data?.phases?.[0], ['week_start', 'week_end', 'focus_skills', 'objectives', 'activities', 'project', 'milestone'], 'roadmap phase');
const roads = await step('roadmap history', () => applicant.roadmaps());
has(roads?.data?.[0], ['id', 'timeframe_weeks', 'created_at'], 'roadmap history item');
await step('roadmap detail', () => applicant.roadmapDetail(road.data.id));

const rec = await step('recommendations (LLM)', () => applicant.recommend({ profile_id: prof.data.id, limit: 10 }));
has(rec?.data, ['profile_id', 'items'], 'recommendations');
has(rec?.data?.items?.[0], ['job.id', 'job.title', 'score', 'explanation', 'matched_skills'], 'recommendation item');
await step('apply', () => jobs.apply(rec.data.items[0].job.id, rec.data.profile_id));
const apps = await step('my applications', () => applicant.applications());
has(apps?.data?.[0], ['id', 'job.title', 'status'], 'application');

// ================= recruiter =================
setToken(recSession.data.access_token);
const created = await step('create job from text (LLM)', () => recruiter.createJob({ description: 'Backend Engineer\n\nRequirements:\n- 3+ years experience\n- Java, Spring Boot and PostgreSQL\n- Docker\nNice to have: Kubernetes, AWS', title: 'Backend Engineer (live test)' }));
has(created?.data, ['id', 'title', 'status', 'version', 'requirements'], 'created job');
const jdR = await step('recruiter upload jd', async () => files.upload(await sampleFile('jd_senior_java_backend.docx'), 'jd'));
await step('create job from file (LLM)', () => recruiter.createJob({ jd_file_id: jdR.data.id }));
const rjobs = await step('recruiter jobs', () => recruiter.jobs());
has(rjobs?.data?.[0], ['id', 'title'], 'recruiter job item');
const rj = await step('recruiter job', () => recruiter.job(created.data.id));
await step('update title', () => recruiter.updateJob(created.data.id, { title: 'Backend Engineer (renamed)' }));
await step('close + reopen', async () => { await recruiter.updateJob(created.data.id, { status: 'closed' }); return recruiter.updateJob(created.data.id, { status: 'open' }); });
// RecruiterPage maps requirements to {name, importance, min_years, weight} and can add {name, importance}
const reqs = rj.data.requirements.map(({ name, importance, min_years, weight }) => ({ name, importance, min_years, weight }));
await step('save requirements', () => recruiter.requirements(created.data.id, { requirements: [...reqs, { name: 'k8s', importance: 'must_have' }] }));

const cvIds = [];
for (const n of ['cv_strong_java_backend.pdf', 'cv_partial_python.docx', 'cv_legacy_word.doc', 'cv_prompt_injection.pdf'])
  cvIds.push((await step(`recruiter upload ${n}`, async () => files.upload(await sampleFile(n), 'cv')))?.data?.id);
let ev = await step('start evaluation', () => recruiter.evaluate(created.data.id, { file_ids: cvIds, profile_ids: [], include_applicants: false }));
has(ev?.data, ['id', 'status', 'progress.done', 'progress.total', 'ranking'], 'evaluation');
const t0 = Date.now();
while (ev?.data && ['queued', 'running'].includes(ev.data.status) && Date.now() - t0 < 600000) {
  await new Promise(r => setTimeout(r, 2000));
  ev = await recruiter.evaluation(ev.data.id);
}
console.log(`ok   evaluation finished: ${ev.data.status} ${ev.data.progress.done}/${ev.data.progress.total}`);
check(ev.data.status === 'done', `evaluation status ${ev.data.status}: ${ev.data.error}`);
has(ev.data.ranking[0], ['profile_id', 'rank', 'label', 'score', 'must_have_coverage', 'experience_fit', 'matched_skills', 'partial_skills', 'missing_skills'], 'ranking row');
has(ev.data.recommendation, ['label', 'reasoning', 'risks', 'interview_questions'], 'recommendation');
for (const r of ev.data.ranking) console.log(`     #${r.rank} ${r.label} ${r.score}`);
const hist = await step('evaluation history', () => recruiter.evaluations(created.data.id));
has(hist?.data?.[0], ['id', 'status', 'created_at'], 'evaluation history item');
const g = await step('graph (relevant, with evaluation)', () => recruiter.graph(created.data.id, { scope: 'relevant', evaluation_id: ev.data.id }));
has(g?.data?.nodes?.[0], ['id', 'type', 'label'], 'graph node');
has(g?.data?.edges?.[0], ['source', 'target', 'type'], 'graph edge');
const ids = new Set(g.data.nodes.map(n => n.id));
check(g.data.edges.every(e => ids.has(e.source) && ids.has(e.target)), 'graph edge points to an unknown node');
await step('graph (all, no evaluation)', () => recruiter.graph(created.data.id, { scope: 'all' }));
const rprof = await step('recruiter profiles list', () => profiles.list());
has(rprof?.data?.[0], ['id', 'label'], 'recruiter profile item');

// applications on the seeded job (owned by the demo recruiter)
const demo = await step('login demo recruiter', () => auth.login({ email: 'recruiter@example.com', password: 'Demo@12345' }));
setToken(demo.data.access_token);
const dj = (await recruiter.jobs()).data.find(j => j.id === rec.data.items[0].job.id);
if (dj) {
  const japps = await step('job applications', () => recruiter.applications(dj.id));
  has(japps?.data?.[0], ['id', 'applicant.full_name', 'applicant.email', 'status', 'score'], 'job application');
  await step('shortlist', () => recruiter.updateApplication(japps.data[0].id, 'shortlisted'));
  const ev2 = await step('evaluate applicants', () => recruiter.evaluate(dj.id, { file_ids: [], profile_ids: [], include_applicants: true }));
  check(ev2?.data?.progress?.total >= 1, 'applicant evaluation has no candidates');
}

// cleanup through the UI's delete path
setToken(appSession.data.access_token);
await step('delete file (cascade)', () => files.remove(jdUp.data.id));

console.log(failures ? `\n${failures} problem(s) found` : '\nNo mismatches: every call and every field the UI reads matched.');
process.exit(failures ? 1 : 0);
