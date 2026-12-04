import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { recruiter } from '../api/recruiterApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import ProfileView from '../../../shared/components/ProfileView.jsx';
import { BarList, Donut, ScoreRing } from '../../../shared/components/charts.jsx';
import {
  Badge, Banner, Button, Card, Empty, ErrorBlock, Field, Icon, LoadingBlock, Modal, PageHeader, StatusBadge,
  useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { COLORS, label, num, pct, relTime } from '../../../shared/services/format.js';

const COLUMNS = [['submitted', 'Submitted', 'indigo'], ['shortlisted', 'Shortlisted', 'green'], ['rejected', 'Rejected', 'red']];

export default function PostingDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [job, apps, evals] = await Promise.all([recruiter.job(id), recruiter.applications(id), recruiter.evaluations(id)]);
    return { job: job.data, apps: apps.data, evals: evals.data };
  }, [id]);
  const [meta, setMeta] = useState(null);
  const [reqs, setReqs] = useState(null);
  const [profile, setProfile] = useState(null);
  const { busy, run, take } = useAction();

  useEffect(() => {
    if (!data) return;
    const j = data.job;
    setMeta({ title: j.title, company: j.company || '', location: j.location || '', employment_type: j.employment_type || '', seniority: j.seniority || '', min_total_years: j.min_total_years ?? '' });
    setReqs(j.requirements.map(({ name, importance, min_years, weight }) => ({ name, importance, min_years: min_years ?? '', weight })));
  }, [data]);

  if (loading || !meta) return error ? <ErrorBlock error={error} onRetry={reload} /> : <Card><LoadingBlock rows={6} /></Card>;
  const { job, apps, evals } = data;
  const must = job.requirements.filter((r) => r.importance === 'must_have');

  async function saveMeta() {
    const body = {
      title: meta.title.trim(), company: meta.company.trim() || null, location: meta.location.trim() || null,
      employment_type: meta.employment_type || null, seniority: meta.seniority || null,
      min_total_years: meta.min_total_years === '' ? null : Number(meta.min_total_years),
    };
    const j = await run(async () => take(await recruiter.updateJob(id, body)), { success: 'Job details saved' });
    if (j) setData((d) => ({ ...d, job: j }));
  }
  async function toggleStatus() {
    const j = await run(async () => take(await recruiter.updateJob(id, { status: job.status === 'open' ? 'closed' : 'open' })),
      { success: job.status === 'open' ? 'Job closed: hidden from applicants' : 'Job reopened' });
    if (j) setData((d) => ({ ...d, job: j }));
  }
  async function saveReqs() {
    const body = reqs.filter((r) => r.name.trim()).map((r) => ({
      name: r.name.trim(), importance: r.importance,
      min_years: r.min_years === '' ? null : Number(r.min_years), weight: r.weight === '' || r.weight == null ? null : Number(r.weight),
    }));
    const j = await run(async () => {
      if (!body.length) throw new Error('Add at least one requirement.');
      return take(await recruiter.requirements(id, { requirements: body }));
    }, { success: 'Requirements saved: candidate scores will be recomputed' });
    if (j) setData((d) => ({ ...d, job: j }));
  }
  async function move(appId, status) {
    const ok = await run(async () => take(await recruiter.updateApplication(appId, status)), { success: `Moved to ${label(status)}` });
    if (ok) setData((d) => ({ ...d, apps: d.apps.map((a) => (a.id === appId ? { ...a, status } : a)) }));
  }
  async function viewProfile(a) {
    const p = await run(async () => (await profiles.detail(a.profile_id)).data);
    if (p) setProfile({ p, who: a.applicant.full_name });
  }
  const setReq = (i, k, v) => setReqs(reqs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const dirty = JSON.stringify(reqs) !== JSON.stringify(job.requirements.map(({ name, importance, min_years, weight }) => ({ name, importance, min_years: min_years ?? '', weight })));

  return (
    <>
      <PageHeader crumbs={[{ label: 'Jobs', to: '/postings' }, { label: job.title }]} title={job.title}
        subtitle={<>{job.company} · {job.location || 'No location'} · <StatusBadge status={job.status} /> · version {job.version} · posted {relTime(job.created_at)}</>}
        actions={<>
          <Button variant="secondary" loading={busy} onClick={toggleStatus}>{job.status === 'open' ? 'Close job' : 'Reopen job'}</Button>
          <Button variant="secondary" icon="graph" to={`/graph?job=${id}`}>Skill graph</Button>
          <Button icon="chart" to={`/evaluate?job=${id}`}>Evaluate candidates</Button>
        </>} />

      <div className="grid g3 mb">
        <Card title="Requirement mix">
          <Donut items={[{ label: 'Must-have', value: must.length, color: COLORS.must }, { label: 'Nice-to-have', value: job.requirements.length - must.length, color: COLORS.nice }]} sub="requirements" />
        </Card>
        <Card title="Score weight by skill" sub="Share of the skill score">
          <BarList items={[...job.requirements].sort((a, b) => b.weight - a.weight).slice(0, 7).map((r) => ({ label: r.name, value: r.weight, color: r.importance === 'must_have' ? COLORS.must : COLORS.nice }))}
            format={(v) => `weight ${num(v, 1)}`} />
        </Card>
        <Card title="Applicants" sub={`${apps.length} total`}>
          <Donut items={COLUMNS.map(([s, l], i) => ({ label: l, value: apps.filter((a) => a.status === s).length, color: [COLORS.must, COLORS.green, '#f87171'][i] }))} sub="applicants" />
        </Card>
      </div>

      <div className="grid g-1-2 mb" style={{ alignItems: 'start' }}>
        <Card title="Job details" actions={<Button size="sm" loading={busy} onClick={saveMeta}>Save</Button>}>
          <div className="stack-sm">
            <Field label="Title"><input className="input" maxLength={120} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} /></Field>
            <Field label="Company"><input className="input" maxLength={120} value={meta.company} onChange={(e) => setMeta({ ...meta, company: e.target.value })} /></Field>
            <Field label="Location"><input className="input" maxLength={120} value={meta.location} onChange={(e) => setMeta({ ...meta, location: e.target.value })} /></Field>
            <div className="grid g2" style={{ gap: 12 }}>
              <Field label="Type"><select className="select" value={meta.employment_type} onChange={(e) => setMeta({ ...meta, employment_type: e.target.value })}>
                <option value="">—</option>{['full_time', 'part_time', 'contract', 'internship'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
              <Field label="Seniority"><select className="select" value={meta.seniority} onChange={(e) => setMeta({ ...meta, seniority: e.target.value })}>
                <option value="">—</option>{['intern', 'junior', 'mid', 'senior', 'lead'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
            </div>
            <Field label="Minimum years of experience"><input className="input" type="number" min={0} max={40} value={meta.min_total_years} onChange={(e) => setMeta({ ...meta, min_total_years: e.target.value })} /></Field>
            <details><summary className="small strong" style={{ cursor: 'pointer' }}>Original description</summary><div className="desc mt-sm">{job.description}</div></details>
          </div>
        </Card>

        <Card title="Requirements" sub="Extracted from the JD. Edit, re-weight or add skills; names like “k8s” are normalised."
          actions={<Button size="sm" loading={busy} disabled={!dirty} onClick={saveReqs}>Save requirements</Button>} pad={false}>
          {dirty && <div style={{ padding: '14px 26px 0' }}><Banner tone="warn">Unsaved changes. Saving bumps the job version, and every candidate score is recomputed automatically.</Banner></div>}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Skill</th><th>Importance</th><th>Min years</th><th>Weight</th><th /></tr></thead>
              <tbody>
                {reqs.map((r, i) => (
                  <tr key={i}>
                    <td><input className="input" aria-label="Skill" value={r.name} maxLength={60} onChange={(e) => setReq(i, 'name', e.target.value)} /></td>
                    <td><select className="select" aria-label="Importance" value={r.importance} onChange={(e) => setReq(i, 'importance', e.target.value)}>
                      <option value="must_have">Must-have</option><option value="nice_to_have">Nice-to-have</option></select></td>
                    <td><input className="input" style={{ width: 90 }} type="number" min={0} max={40} aria-label="Minimum years" value={r.min_years} onChange={(e) => setReq(i, 'min_years', e.target.value)} /></td>
                    <td><input className="input" style={{ width: 90 }} type="number" min={0.5} max={10} step={0.5} aria-label="Weight" value={r.weight ?? ''} placeholder="auto" onChange={(e) => setReq(i, 'weight', e.target.value)} /></td>
                    <td><button className="icon-btn" style={{ color: 'var(--muted)' }} aria-label="Remove requirement" onClick={() => setReqs(reqs.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '12px 26px 20px' }}><Button variant="secondary" size="sm" icon="plus" onClick={() => setReqs([...reqs, { name: '', importance: 'must_have', min_years: '', weight: '' }])}>Add skill</Button></div>
        </Card>
      </div>

      <Card className="mb" title="Applicant pipeline" sub="Scores are computed from each applicant's verified CV skills"
        actions={apps.length > 0 && <Button size="sm" variant="secondary" icon="chart" to={`/evaluate?job=${id}&applicants=1`}>Evaluate all applicants</Button>}>
        {apps.length ? (
          <div className="kanban">
            {COLUMNS.map(([s, title, tone]) => (
              <div className="kanban-col" key={s}>
                <h4><span>{title}</span><Badge tone={tone}>{apps.filter((a) => a.status === s).length}</Badge></h4>
                {apps.filter((a) => a.status === s).map((a) => (
                  <div className="kcard" key={a.id}>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <ScoreRing value={a.score ?? 0} size={44} stroke={5} />
                      <div style={{ minWidth: 0 }}><b>{a.applicant.full_name}</b><div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.applicant.email}</div>
                        <div className="tiny muted">Must-haves {pct(a.must_have_coverage)} · {relTime(a.created_at)}</div></div>
                    </div>
                    <div className="row mt-sm" style={{ gap: 6 }}>
                      <Button variant="ghost" size="sm" icon="eye" onClick={() => viewProfile(a)}>CV</Button>
                      {COLUMNS.filter(([x]) => x !== s).map(([x, t]) => <Button key={x} variant="secondary" size="sm" disabled={busy} onClick={() => move(a.id, x)}>{x === 'submitted' ? 'Reset' : t.replace('ed', '')}</Button>)}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : <Empty icon="users" title="No applicants yet" text={job.status === 'open' ? 'Applicants appear here when they apply from the job board.' : 'This job is closed.'} />}
      </Card>

      <Card title="Evaluation runs" pad={!evals.length}>
        {evals.length ? (
          <table className="table">
            <thead><tr><th>Run</th><th>Status</th><th>Candidates</th><th>Started</th><th>Finished</th></tr></thead>
            <tbody>{evals.map((e) => (
              <tr key={e.id} className="click" onClick={() => navigate(`/evaluations/${e.id}`)}>
                <td className="strong">#{e.id.slice(-5).toUpperCase()}</td><td><StatusBadge status={e.status} /></td>
                <td>{e.candidate_count || `${e.progress.done}/${e.progress.total}`}</td><td className="muted">{relTime(e.created_at)}</td>
                <td className="muted">{e.finished_at ? relTime(e.finished_at) : '—'}</td>
              </tr>))}</tbody>
          </table>
        ) : <Empty icon="chart" title="No evaluations yet" action={<Button to={`/evaluate?job=${id}`}>Evaluate candidates</Button>} />}
      </Card>

      <Modal open={!!profile} title={profile ? `${profile.who} · CV profile` : ''} onClose={() => setProfile(null)}>
        {profile && <ProfileView profile={profile.p} />}
      </Modal>
    </>
  );
}
