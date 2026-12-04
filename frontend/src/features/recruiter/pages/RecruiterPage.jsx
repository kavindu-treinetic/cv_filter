import React from 'react';
import { useNavigate } from 'react-router-dom';
import { recruiter } from '../api/recruiterApi.js';
import { useSession } from '../../../shared/services/session.js';
import { BarList, Donut } from '../../../shared/components/charts.jsx';
import { Button, Card, Empty, ErrorBlock, LoadingBlock, PageHeader, Stat, StatusBadge, useAsync } from '../../../shared/components/ui.jsx';
import { COLORS, num, relTime } from '../../../shared/services/format.js';

const MAX_JOBS = 15;

export default function RecruiterPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(async () => {
    const jobs = (await recruiter.jobs()).data;
    const details = await Promise.all(jobs.slice(0, MAX_JOBS).map(async (j) => {
      const [apps, evals] = await Promise.all([recruiter.applications(j.id), recruiter.evaluations(j.id)]);
      return { job: j, apps: apps.data, evals: evals.data };
    }));
    return { jobs, details };
  }, []);

  const header = (
    <PageHeader title={`Hiring overview${user.company_name ? ` · ${user.company_name}` : ''}`}
      subtitle="Your roles, applicants and AI-assisted evaluations at a glance."
      actions={<><Button variant="secondary" icon="chart" to="/evaluate">Evaluate CVs</Button><Button icon="plus" to="/postings?new=1">Post a job</Button></>} />
  );
  if (loading) return <>{header}<Card><LoadingBlock rows={6} /></Card></>;
  if (error) return <>{header}<ErrorBlock error={error} onRetry={reload} /></>;
  if (!data.jobs.length) {
    return <>{header}<Card><Empty icon="briefcase" title="Post your first role"
      text="Paste or upload a job description. Requirements are extracted automatically, and you can edit them before evaluating candidates."
      action={<Button icon="plus" to="/postings?new=1">Post a job</Button>} /></Card></>;
  }

  const { jobs } = data;
  const details = [...data.details].sort((a, b) => b.apps.length - a.apps.length || b.evals.length - a.evals.length);
  const apps = details.flatMap((d) => d.apps);
  const evals = details.flatMap((d) => d.evals.map((e) => ({ ...e, job: d.job })));
  const evaluated = details.reduce((s, d) => s + (d.evals.find((e) => e.status === 'done')?.candidate_count || 0), 0);
  const status = (s) => apps.filter((a) => a.status === s).length;
  const skillDemand = {};
  jobs.forEach((j) => j.requirements.forEach((r) => {
    skillDemand[r.name] ||= { must: 0, all: 0 };
    skillDemand[r.name].all += 1;
    if (r.importance === 'must_have') skillDemand[r.name].must += 1;
  }));
  const demand = Object.entries(skillDemand).sort((a, b) => b[1].all - a[1].all || b[1].must - a[1].must).slice(0, 8);
  const scored = details.map((d) => ({ d, best: Math.max(-1, ...d.apps.map((a) => a.score ?? -1)) }));

  return (
    <>
      {header}
      <div className="grid g4 mb">
        <Stat icon="briefcase" label="Open roles" value={jobs.filter((j) => j.status === 'open').length} sub={`${jobs.length} total postings`} />
        <Stat icon="users" tone="teal" label="Applicants" value={apps.length} sub={`${status('shortlisted')} shortlisted`} />
        <Stat icon="chart" tone="purple" label="CVs evaluated" value={evaluated} sub={`${evals.length} evaluation runs`} />
        <Stat icon="target" tone="orange" label="Best applicant score" value={apps.length ? num(Math.max(...apps.map((a) => a.score ?? 0))) : '—'} sub="Across all open roles" />
      </div>

      <div className="grid g3 mb">
        <Card title="Applicants per role" sub="Busiest roles first">
          <BarList items={details.slice(0, 8).map((d) => ({ label: d.job.title, value: d.apps.length, onClick: () => navigate(`/postings/${d.job.id}`) }))}
            format={(v) => `${v} applicant${v === 1 ? '' : 's'}`} empty="No applicants yet" />
        </Card>
        <Card title="Application pipeline">
          <Donut items={[
            { label: 'Submitted', value: status('submitted'), color: COLORS.must },
            { label: 'Shortlisted', value: status('shortlisted'), color: COLORS.green },
            { label: 'Rejected', value: status('rejected'), color: '#f87171' },
          ]} sub="applications" />
        </Card>
        <Card title="Most demanded skills" sub="Across your postings">
          <BarList items={demand.map(([name, v]) => ({ label: name, value: v.all, sub: v.must ? `${v.must} must-have` : 'nice-to-have', color: v.must ? COLORS.must : COLORS.nice }))}
            format={(v) => `${v} role${v === 1 ? '' : 's'}`} />
        </Card>
      </div>

      <Card title="Your roles" pad={false} actions={<Button variant="ghost" size="sm" to="/postings">Manage jobs</Button>}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Role</th><th>Status</th><th>Requirements</th><th>Applicants</th><th>Top applicant</th><th>Last evaluation</th><th className="right">Actions</th></tr></thead>
            <tbody>{scored.map(({ d, best }) => {
              const last = d.evals[0];
              const must = d.job.requirements.filter((r) => r.importance === 'must_have').length;
              return (
                <tr key={d.job.id} className="click" onClick={() => navigate(`/postings/${d.job.id}`)}>
                  <td><b>{d.job.title}</b><div className="small muted">{d.job.location || '—'} · posted {relTime(d.job.created_at)}</div></td>
                  <td><StatusBadge status={d.job.status} /></td>
                  <td className="muted">{must} must · {d.job.requirements.length - must} nice</td>
                  <td>{d.apps.length}</td>
                  <td>{best >= 0 ? <><b>{num(best)}</b><span className="muted">/100</span></> : <span className="muted">—</span>}</td>
                  <td>{last ? <><StatusBadge status={last.status} /> <span className="small muted">{relTime(last.created_at)}</span></> : <span className="muted">Never</span>}</td>
                  <td className="right nowrap" onClick={(e) => e.stopPropagation()}>
                    {last?.status === 'done' && <Button variant="ghost" size="sm" to={`/evaluations/${last.id}`}>Results</Button>}
                    <Button variant="ghost" size="sm" to={`/evaluate?job=${d.job.id}`}>Evaluate</Button>
                    <Button variant="ghost" size="sm" to={`/graph?job=${d.job.id}`}>Graph</Button>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </Card>

      {evals.length > 0 && (
        <Card className="mt" title="Recent evaluations" pad={false}>
          <table className="table">
            <thead><tr><th>Role</th><th>Status</th><th>Candidates</th><th>Started</th><th /></tr></thead>
            <tbody>{evals.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6).map((e) => (
              <tr key={e.id} className="click" onClick={() => navigate(`/evaluations/${e.id}`)}>
                <td className="strong">{e.job.title}</td><td><StatusBadge status={e.status} /></td>
                <td>{e.candidate_count || `${e.progress.done}/${e.progress.total}`}</td><td className="muted">{relTime(e.created_at)}</td>
                <td className="right"><Button variant="ghost" size="sm">Open</Button></td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
