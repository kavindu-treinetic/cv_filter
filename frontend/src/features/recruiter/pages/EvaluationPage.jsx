import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { recruiter } from '../api/recruiterApi.js';
import { files } from '../../files/api/filesApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import ProfileView from '../../../shared/components/ProfileView.jsx';
import { BreakdownBar, BreakdownLegend, ColumnChart, Radar } from '../../../shared/components/charts.jsx';
import {
  AiProgress, Badge, Banner, Button, Card, Chips, Empty, ErrorBlock, Field, FileDrop, FilePill, Icon, LoadingBlock, Modal,
  PageHeader, StatusBadge, Toggle, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { SERIES, fmtSize, num, pct, relTime, shortId, validateFile } from '../../../shared/services/format.js';

export default function EvaluationPage() {
  const { id } = useParams();
  return id ? <EvaluationResult id={id} key={id} /> : <StartEvaluation />;
}

/* ---------------------------------------------------------------- start */
function StartEvaluation() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [jobId, setJobId] = useState(params.get('job') || '');
  const [cvs, setCvs] = useState([]);
  const [picked, setPicked] = useState([]);
  const [includeApplicants, setIncludeApplicants] = useState(params.get('applicants') === '1');
  const { busy, run, take } = useAction();
  const base = useAsync(async () => {
    const [jobs, ps] = await Promise.all([recruiter.jobs(), profiles.list()]);
    return { jobs: jobs.data, profiles: ps.data };
  }, []);
  const jid = jobId || base.data?.jobs[0]?.id || '';
  const perJob = useAsync(async () => {
    if (!jid) return null;
    const [apps, evals] = await Promise.all([recruiter.applications(jid), recruiter.evaluations(jid)]);
    return { apps: apps.data, evals: evals.data };
  }, [jid]);
  const job = base.data?.jobs.find((j) => j.id === jid);

  function addFiles(list) {
    try {
      list.forEach(validateFile);
      setCvs((cur) => [...cur, ...list.filter((f) => !cur.some((c) => c.name === f.name && c.size === f.size))].slice(0, 10));
    } catch (e) { run(async () => { throw e; }); }
  }
  async function start() {
    const ev = await run(async () => {
      if (!jid) throw new Error('Choose a job first.');
      if (!cvs.length && !picked.length && !includeApplicants) throw new Error('Add CVs, pick existing profiles or include applicants.');
      const fileIds = [];
      for (const f of cvs) fileIds.push(take(await files.upload(f, 'cv')).id);
      return take(await recruiter.evaluate(jid, { file_ids: fileIds, profile_ids: picked, include_applicants: includeApplicants }));
    });
    if (ev) navigate(`/evaluations/${ev.id}`);
  }

  const total = cvs.length + picked.length + (includeApplicants ? perJob.data?.apps.length || 0 : 0);
  return (
    <>
      <PageHeader crumbs={[{ label: 'Jobs', to: '/postings' }, { label: 'Candidate evaluation' }]} title="Candidate evaluation"
        subtitle="Upload several CVs, score them against one role, and get a reasoned recommendation." />
      {base.loading ? <Card><LoadingBlock /></Card> : base.error ? <ErrorBlock error={base.error} onRetry={base.reload} /> : !base.data.jobs.length ? (
        <Card><Empty icon="briefcase" title="Post a job first" text="Candidates are evaluated against a job's requirements." action={<Button to="/postings?new=1">Post a job</Button>} /></Card>
      ) : (
        <div className="grid g-1-2" style={{ alignItems: 'start' }}>
          <div className="stack">
            <Card eyebrow="Step 1" title="Target role">
              <Field label="Job">
                <select className="select" value={jid} onChange={(e) => { setJobId(e.target.value); setIncludeApplicants(false); }}>
                  {base.data.jobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.status})</option>)}
                </select>
              </Field>
              {job && (
                <div className="mt-sm">
                  <div className="mini-label">Must-haves</div>
                  <Chips items={job.requirements.filter((r) => r.importance === 'must_have').map((r) => r.name)} tone="missing" />
                  <div className="mini-label mt-sm">Nice-to-haves</div>
                  <Chips items={job.requirements.filter((r) => r.importance === 'nice_to_have').map((r) => r.name)} />
                </div>
              )}
            </Card>
            {perJob.data?.evals.length > 0 && (
              <Card title="Previous runs" pad={false}>
                <table className="table"><tbody>{perJob.data.evals.slice(0, 5).map((e) => (
                  <tr key={e.id} className="click" onClick={() => navigate(`/evaluations/${e.id}`)}>
                    <td><StatusBadge status={e.status} /></td><td>{e.candidate_count} candidates</td><td className="muted">{relTime(e.created_at)}</td>
                  </tr>))}</tbody></table>
              </Card>
            )}
          </div>

          <Card eyebrow="Step 2" title="Candidates" sub="Up to 10 new CVs per run, plus existing profiles and applicants">
            <div className="stack-sm">
              <FileDrop multiple onFiles={addFiles} title="Drop CVs here" hint="PDF, DOC or DOCX · max 5 MB each · up to 10" />
              {cvs.map((f, i) => <FilePill key={i} name={f.name} sub={fmtSize(f.size)} onRemove={() => setCvs(cvs.filter((_, j) => j !== i))} />)}
              {base.data.profiles.length > 0 && (
                <details>
                  <summary className="strong small" style={{ cursor: 'pointer', margin: '6px 0' }}>Re-use previously uploaded CVs ({base.data.profiles.length})</summary>
                  <div className="grid g2" style={{ gap: 8 }}>
                    {base.data.profiles.map((p) => (
                      <label className="check list-btn" key={p.id}>
                        <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                        <span style={{ flex: 1, minWidth: 0 }}><b>{p.label}</b><br /><span className="tiny muted">{p.file_name} · {p.skill_count} skills</span></span>
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <label className="check callout gray">
                <input type="checkbox" checked={includeApplicants} disabled={!perJob.data?.apps.length} onChange={(e) => setIncludeApplicants(e.target.checked)} />
                <span>Include everyone who applied to this job <b>({perJob.data?.apps.length ?? 0})</b></span>
              </label>
              <div className="between mt-sm">
                <span className="muted small">{total} candidate{total === 1 ? '' : 's'} selected</span>
                <Button size="lg" icon="sparkles" loading={busy} onClick={start} disabled={!total}>Start evaluation</Button>
              </div>
              <AiProgress active={busy} title="Uploading CVs…" detail="Extraction continues in the background after this" />
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

/* --------------------------------------------------------------- result */
function EvaluationResult({ id }) {
  const navigate = useNavigate();
  const [ev, setEv] = useState(null);
  const [error, setError] = useState('');
  const [blind, setBlind] = useState(true);
  const [compare, setCompare] = useState([]);
  const [profile, setProfile] = useState(null);
  const { run } = useAction();

  useEffect(() => {
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const r = (await recruiter.evaluation(id)).data;
        if (!alive) return;
        setEv(r);
        if (['queued', 'running'].includes(r.status)) timer = setTimeout(poll, 2000);
      } catch (e) {
        if (alive) setError(e.message);
      }
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [id]);

  const ctx = useAsync(async () => {
    if (!ev?.job_id) return null;
    const [job, apps] = await Promise.all([recruiter.job(ev.job_id), recruiter.applications(ev.job_id)]);
    return { job: job.data, names: Object.fromEntries(apps.data.map((a) => [a.profile_id, a.applicant.full_name])) };
  }, [ev?.job_id, ev?.status]);

  useEffect(() => {
    if (ev?.ranking?.length && !compare.length) setCompare(ev.ranking.slice(0, 3).map((r) => r.profile_id));
  }, [ev, compare.length]);

  const comparison = useMemo(() => {
    if (!ev || !ctx.data) return null;
    const reqs = [...ctx.data.job.requirements].sort((a, b) => (a.importance === b.importance ? 0 : a.importance === 'must_have' ? -1 : 1));
    const categories = [...new Set(reqs.map((r) => r.category))];
    const rows = ev.ranking.filter((r) => compare.includes(r.profile_id));
    const statusOf = (row, name) => (row.matched_skills.includes(name) ? 'match' : row.partial_skills.includes(name) ? 'partial' : 'missing');
    const radar = rows.map((row, i) => ({
      label: row.label, color: SERIES[i % SERIES.length],
      values: categories.map((c) => {
        const inCat = reqs.filter((r) => r.category === c);
        return inCat.reduce((s, r) => s + ({ match: 1, partial: 0.5, missing: 0 }[statusOf(row, r.name)]), 0) / inCat.length;
      }),
    }));
    return { reqs, categories, rows, radar, statusOf };
  }, [ev, ctx.data, compare]);

  if (error) return <ErrorBlock error={error} />;
  if (!ev) return <Card><LoadingBlock rows={6} /></Card>;
  const job = ctx.data?.job;
  const name = (row) => (!blind && ctx.data?.names[row.profile_id]) || row.label;
  const running = ['queued', 'running'].includes(ev.status);
  const rec = ev.recommendation;
  const recRow = rec && ev.ranking.find((r) => r.profile_id === rec.profile_id);
  const runnerRow = rec?.runner_up_id && ev.ranking.find((r) => r.profile_id === rec.runner_up_id);
  const mustNames = new Set((job?.requirements || []).filter((r) => r.importance === 'must_have').map((r) => r.name));
  const mustTotal = mustNames.size;
  const niceTotal = (job?.requirements.length || 0) - mustTotal;

  async function viewProfile(row) {
    const p = await run(async () => (await profiles.detail(row.profile_id)).data);
    if (p) setProfile({ p, title: name(row) });
  }
  const toggleCompare = (pid) => setCompare(compare.includes(pid) ? compare.filter((x) => x !== pid) : [...compare, pid].slice(-3));

  return (
    <>
      <PageHeader crumbs={[{ label: 'Jobs', to: '/postings' }, { label: job?.title || '…', to: job ? `/postings/${job.id}` : undefined }, { label: `Evaluation ${shortId(id)}` }]}
        title="Candidate evaluation"
        subtitle={`${ev.progress.total} CVs against ${mustTotal} must-have and ${niceTotal} nice-to-have requirements · started ${relTime(ev.created_at)}`}
        actions={<>
          <Toggle on={blind} onChange={setBlind}>Blind ranking</Toggle>
          <Button variant="secondary" icon="plus" to={`/evaluate?job=${ev.job_id}`}>Add CVs</Button>
          <Button icon="graph" to={`/graph?job=${ev.job_id}&evaluation=${id}`} disabled={running}>Open skill graph</Button>
        </>} />

      <Card className="mb">
        <div className="row" style={{ flexWrap: 'nowrap', gap: 20 }}>
          <b className="nowrap">{running ? (ev.status === 'queued' ? 'Queued…' : 'Processing CVs…') : ev.status === 'failed' ? 'Evaluation failed' : 'Processing complete'}</b>
          <div className="progress"><span style={{ width: `${ev.progress.total ? (ev.progress.done / ev.progress.total) * 100 : 0}%` }} /></div>
          <span className="small muted nowrap">{ev.progress.done} / {ev.progress.total} parsed{ev.degraded ? ' · some steps used the fallback' : ''}{ev.warnings.length ? ` · ${ev.warnings.length} warning${ev.warnings.length > 1 ? 's' : ''}` : ''}</span>
        </div>
        {running && <div className="mt-sm"><AiProgress active title="Extracting and scoring CVs…" detail="One CV at a time on the shared model server · this page updates automatically" /></div>}
      </Card>

      <div className="stack-sm mb">
        {ev.error && <Banner tone="error" title="This run failed">{ev.error}</Banner>}
        {ev.stale && <Banner tone="warn" title="Requirements changed after this run">Scores below are already recomputed; the written recommendation is from the original run. <Button variant="ghost" size="sm" to={`/evaluate?job=${ev.job_id}`}>Run again</Button></Banner>}
        {ev.warnings.map((w) => <Banner tone="warn" key={w}>{w}</Banner>)}
      </div>

      {rec && recRow && (
        <div className="rec-dark mb">
          <div>
            <div className="eyebrow">Recommended
              <span className="tag">{recRow.score >= (ev.ranking[0]?.score ?? 0) ? 'Agrees with score leader' : 'Differs from score leader: see reasoning'}</span>
              {ev.degraded && <span className="tag">Template reasoning</span>}</div>
            <h2>{name(recRow)} · {num(recRow.score)} / 100</h2>
            <p>{rec.reasoning}</p>
            <div className="grid g2" style={{ gap: 18 }}>
              <div><h4>Risks</h4><ul>{rec.risks.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
              <div><h4>Interview questions</h4><ul>{rec.interview_questions.map((q, i) => <li key={i}>{q}</li>)}</ul></div>
            </div>
          </div>
          {runnerRow ? (
            <div className="runner">
              <div className="eyebrow" style={{ color: 'var(--navy-muted)' }}>Runner-up</div>
              <h3>{name(runnerRow)} · {num(runnerRow.score)}</h3>
              <p>Covers {runnerRow.breakdown.must_have_matched} of {runnerRow.breakdown.must_have_total} must-haves
                {runnerRow.total_years_experience != null ? ` with ${num(runnerRow.total_years_experience, 1)} years of experience` : ''}.
                {runnerRow.missing_skills.length ? ` Not evidenced: ${runnerRow.missing_skills.slice(0, 3).join(', ')}.` : ' No missing requirements.'}</p>
              <div className="mt-sm"><BreakdownBar breakdown={runnerRow.breakdown} /></div>
            </div>
          ) : <div className="runner"><p>Only one candidate was evaluated.</p></div>}
        </div>
      )}

      {ev.ranking.length > 0 && (
        <Card className="mb" title="Ranking" pad={false} actions={<BreakdownLegend penalty={ev.ranking.some((r) => r.breakdown.penalty > 0)} />}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>Candidate</th><th style={{ minWidth: 260 }}>Score</th><th>Must-haves</th><th>Strengths</th><th>Risks</th><th>Compare</th><th /></tr></thead>
              <tbody>{ev.ranking.map((row) => {
                const missingMust = row.missing_skills.filter((s) => mustNames.has(s));
                return (
                  <tr key={row.profile_id} className={rec?.profile_id === row.profile_id ? 'hl' : ''}>
                    <td style={{ fontSize: 18, fontWeight: 700 }}>{row.rank}</td>
                    <td><b>{name(row)}</b><div className="small muted">{row.total_years_experience != null ? `${num(row.total_years_experience, 1)} yrs experience` : 'Experience not stated'}</div></td>
                    <td><div className="row" style={{ flexWrap: 'nowrap' }}><b style={{ fontSize: 20, width: 40 }}>{num(row.score)}</b><div style={{ flex: 1 }}><BreakdownBar breakdown={row.breakdown} /></div></div></td>
                    <td className="nowrap">{row.breakdown.must_have_matched} / {row.breakdown.must_have_total}</td>
                    <td><Chips items={row.matched_skills} tone="match" max={3} /></td>
                    <td>{missingMust.length ? <Chips items={missingMust} tone="missing" max={3} /> : row.partial_skills.length ? <Chips items={row.partial_skills} tone="partial" max={2} /> : <span className="small muted">None on must-haves</span>}</td>
                    <td><input type="checkbox" aria-label={`Compare ${name(row)}`} checked={compare.includes(row.profile_id)} onChange={() => toggleCompare(row.profile_id)} style={{ width: 17, height: 17, accentColor: 'var(--primary)' }} /></td>
                    <td><Button variant="ghost" size="sm" icon="eye" onClick={() => viewProfile(row)}>CV</Button></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </Card>
      )}

      {comparison && comparison.rows.length > 0 && (
        <div className="grid g-1-2 mb" style={{ alignItems: 'start' }}>
          <Card title="Competency comparison" sub="Requirement coverage per competency area">
            <Radar axes={comparison.categories} series={comparison.radar.map((s, i) => ({ ...s, label: name(comparison.rows[i]) }))} />
          </Card>
          <Card title="Requirement coverage" sub="Tick up to 3 candidates in the ranking to compare" pad={false}>
            <div className="table-wrap" style={{ padding: '12px 20px 20px' }}>
              <table className="matrix">
                <thead><tr><th>Requirement</th>{comparison.rows.map((r) => <th key={r.profile_id}>{name(r)}</th>)}</tr></thead>
                <tbody>{comparison.reqs.map((req) => (
                  <tr key={req.key}>
                    <th>{req.name} {req.importance === 'must_have' && <Badge tone="orange">Must</Badge>}</th>
                    {comparison.rows.map((row) => {
                      const s = comparison.statusOf(row, req.name);
                      return <td key={row.profile_id} className={`cell-${s}`}>{s === 'match' ? '✓ Has' : s === 'partial' ? '◐ Partial' : '✗ Missing'}</td>;
                    })}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {ev.ranking.length > 1 && (
        <Card className="mb" title="Score distribution" sub="All candidates in this run">
          <ColumnChart items={ev.ranking.map((r) => ({ label: name(r), value: r.score }))} />
        </Card>
      )}

      {!running && !ev.ranking.length && ev.status !== 'failed' && <Card><Empty icon="users" title="No candidates could be scored" text="Check the warnings above." /></Card>}

      <p className="small muted">Scores are computed in code from the requirements and each CV’s verified skills; gemma4:26b only writes the reasoning.
        Names, photos and contact details are never sent to the model. This ranking supports your decision; it does not make it.</p>

      <Modal open={!!profile} title={profile ? `${profile.title} · CV profile` : ''} onClose={() => setProfile(null)}>
        {profile && <ProfileView profile={profile.p} />}
      </Modal>
    </>
  );
}
