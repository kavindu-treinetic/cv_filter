import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { applicant } from '../api/applicantApi.js';
import { jobs } from '../../jobs/api/jobsApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import CvPicker from './CvPicker.jsx';
import { BreakdownBar, BreakdownLegend, ScoreRing } from '../../../shared/components/charts.jsx';
import {
  AiProgress, Badge, Button, Card, Chips, Empty, ErrorBlock, Icon, LoadingBlock, PageHeader, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { label, num, pct } from '../../../shared/services/format.js';

export default function RecommendationsPage() {
  const navigate = useNavigate();
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [ps, apps] = await Promise.all([profiles.list(), applicant.applications()]);
    return { profiles: ps.data, applied: new Set(apps.data.map((a) => a.job.id)) };
  }, []);
  const [profileId, setProfileId] = useState('');
  const [result, setResult] = useState(null);
  const find = useAction();
  const act = useAction();
  const pid = profileId || data?.profiles[0]?.id || '';

  async function search() {
    const r = await find.run(async () => {
      if (!pid) throw new Error('Choose or upload a CV first.');
      return find.take(await applicant.recommend({ profile_id: pid, limit: 10 }));
    });
    if (r) setResult(r);
  }
  async function analyse(jobId) {
    const g = await act.run(async () => act.take(await applicant.gap({ profile_id: result.profile_id, job_id: jobId })));
    if (g) navigate(`/gap/${g.id}`);
  }
  async function apply(jobId) {
    const ok = await act.run(async () => act.take(await jobs.apply(jobId, result.profile_id)), { success: 'Application submitted' });
    if (ok) setData((d) => ({ ...d, applied: new Set([...d.applied, jobId]) }));
  }

  const items = result?.items || [];
  const top = items.slice(0, 5);
  return (
    <>
      <PageHeader title="Job matches" subtitle="Open roles ranked by how well your verified CV skills cover their requirements." />
      {loading ? <Card><LoadingBlock /></Card> : error ? <ErrorBlock error={error} onRetry={reload} /> : (
        <div className="grid g-1-2" style={{ alignItems: 'start' }}>
          <Card title="Your CV">
            <CvPicker items={data.profiles} value={pid} onChange={(v) => { setProfileId(v); setResult(null); }}
              onCreated={(p) => setData((d) => ({ ...d, profiles: [{ ...p, skill_count: p.skills.length }, ...d.profiles] }))} />
            <div className="mt"><Button icon="target" loading={find.busy} onClick={search} disabled={!pid}>Find matching jobs</Button></div>
            <div className="mt-sm"><AiProgress active={find.busy} title="Ranking open jobs…" detail="Scores come from your verified skills; the AI explains the top 5" /></div>
          </Card>

          <Card title="Score comparison" sub={items.length ? 'Composition of each job’s match score' : undefined} actions={items.length ? <BreakdownLegend /> : null}>
            {!result ? <Empty icon="target" title="Pick a CV and search" text="We compare it with every open job and rank the best fits." /> : !items.length ? (
              <Empty icon="briefcase" title="No matching jobs yet" text="No open job shares a skill with this CV." />
            ) : (
              <div className="stack-sm">
                {items.map((it) => (
                  <div key={it.job.id} className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
                    <div style={{ width: 210, flex: 'none' }} className="small"><b>{it.job.title}</b><div className="muted">{it.job.company}</div></div>
                    <div style={{ flex: 1 }}><BreakdownBar breakdown={it.breakdown} height={12} /></div>
                    <b style={{ width: 40, textAlign: 'right' }}>{num(it.score)}</b>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {top.length > 1 && (
        <Card className="mt" title="Side-by-side: top matches" pad={false}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th />{top.map((it) => <th key={it.job.id}>{it.job.title}</th>)}</tr></thead>
              <tbody>
                <tr><td className="muted">Score</td>{top.map((it) => <td key={it.job.id}><b>{num(it.score)}</b>/100</td>)}</tr>
                <tr><td className="muted">Must-haves</td>{top.map((it) => <td key={it.job.id}>{it.breakdown.must_have_matched} / {it.breakdown.must_have_total}</td>)}</tr>
                <tr><td className="muted">Experience fit</td>{top.map((it) => <td key={it.job.id}>{pct(it.experience_fit)}</td>)}</tr>
                <tr><td className="muted">Seniority</td>{top.map((it) => <td key={it.job.id}>{label(it.job.seniority)}</td>)}</tr>
                <tr><td className="muted">Main gaps</td>{top.map((it) => <td key={it.job.id}><Chips items={it.missing_skills} tone="missing" max={3} /></td>)}</tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {items.length > 0 && (
        <div className="stack mt">
          {items.map((it, i) => (
            <div className="card card-pad" key={it.job.id}>
              <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', gap: 20 }}>
                <ScoreRing value={it.score} size={84} label={`#${i + 1}`} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="between" style={{ alignItems: 'flex-start' }}>
                    <div>
                      <h3 style={{ fontSize: 19 }}>{it.job.title}</h3>
                      <div className="job-meta mt-sm">
                        <span><Icon name="briefcase" size={14} />{it.job.company}</span>
                        {it.job.location && <span><Icon name="pin" size={14} />{it.job.location}</span>}
                        {it.job.employment_type && <span>{label(it.job.employment_type)}</span>}
                        {it.job.seniority && <span>{label(it.job.seniority)}</span>}
                      </div>
                    </div>
                    <div className="row">
                      {data.applied.has(it.job.id) ? <Badge tone="green" icon="check">Applied</Badge>
                        : <Button variant="secondary" size="sm" disabled={act.busy} onClick={() => apply(it.job.id)}>Apply</Button>}
                      <Button size="sm" icon="columns" disabled={act.busy} onClick={() => analyse(it.job.id)}>Analyse gap</Button>
                    </div>
                  </div>
                  {it.explanation && <p className="mt-sm" style={{ color: 'var(--text-2)' }}><Icon name="sparkles" size={14} style={{ color: 'var(--primary)', verticalAlign: -2 }} /> {it.explanation}</p>}
                  <div className="grid g3 mt-sm" style={{ gap: 14 }}>
                    <div><div className="mini-label">You have ({it.matched_skills.length})</div><Chips items={it.matched_skills} tone="match" max={8} /></div>
                    <div><div className="mini-label">Partial ({it.partial_skills.length})</div><Chips items={it.partial_skills} tone="partial" max={6} /></div>
                    <div><div className="mini-label">Missing ({it.missing_skills.length})</div><Chips items={it.missing_skills} tone="missing" max={6} /></div>
                  </div>
                  <div className="row mt-sm small muted"><span>Must-haves {it.breakdown.must_have_matched}/{it.breakdown.must_have_total}</span>·<span>Experience fit {pct(it.experience_fit)}</span></div>
                </div>
              </div>
            </div>
          ))}
          <AiProgress active={act.busy} title="Working…" />
        </div>
      )}
    </>
  );
}
