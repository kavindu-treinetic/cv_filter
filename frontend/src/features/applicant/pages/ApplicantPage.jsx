import React from 'react';
import { useNavigate } from 'react-router-dom';
import { applicant } from '../api/applicantApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import { useSession } from '../../../shared/services/session.js';
import { BarList, ColumnChart, Donut, ScoreRing } from '../../../shared/components/charts.jsx';
import { Badge, Button, Card, Empty, ErrorBlock, Icon, LoadingBlock, PageHeader, Stat, StatusBadge, useAsync } from '../../../shared/components/ui.jsx';
import { COLORS, groupBy, num, relTime } from '../../../shared/services/format.js';

export default function ApplicantPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(async () => {
    const [ps, gaps, roads, apps] = await Promise.all([
      profiles.list(), applicant.gaps(), applicant.roadmaps(), applicant.applications(),
    ]);
    const latest = ps.data[0] ? (await profiles.detail(ps.data[0].id)).data : null;
    return { profiles: ps.data, gaps: gaps.data, roadmaps: roads.data, apps: apps.data, latest };
  }, []);

  const first = user.full_name.split(' ')[0];
  const header = (
    <PageHeader title={`Welcome back, ${first}`} subtitle="Here is where your career profile stands today."
      actions={<><Button variant="secondary" icon="upload" to="/documents">Upload CV</Button><Button icon="columns" to="/gap">New gap analysis</Button></>} />
  );
  if (loading) return <>{header}<Card><LoadingBlock rows={5} /></Card></>;
  if (error) return <>{header}<ErrorBlock error={error} onRetry={reload} /></>;

  const { gaps, roadmaps, apps, latest } = data;
  if (!data.profiles.length) {
    return (
      <>
        {header}
        <Card>
          <Empty icon="file" title="Start with your CV"
            text="Upload a CV (PDF, DOC or DOCX). We extract your skills (each one backed by a quote from your CV) and compare them with any job."
            action={<Button icon="upload" to="/gap">Upload CV and analyse a job</Button>} />
          <div className="grid g3 mt">
            {[['1 · Upload', 'file', 'Your CV is parsed and skills are verified against the text.'],
              ['2 · Compare', 'columns', 'See what you have and what you haven’t for a target role.'],
              ['3 · Plan', 'route', 'Get a week-by-week roadmap for 4 weeks, 3 or 6 months.']].map(([t, i, d]) => (
              <div className="callout gray" key={t}><Icon name={i} /><div className="strong mt-sm">{t}</div><div className="small muted">{d}</div></div>
            ))}
          </div>
        </Card>
      </>
    );
  }

  const best = gaps.reduce((b, g) => (!b || g.score > b.score ? g : b), null);
  const history = [...gaps].reverse().slice(-10);
  const byStatus = groupBy(apps, 'status');
  const skillsByCat = latest ? Object.entries(groupBy(latest.skills, 'category')).sort((a, b) => b[1].length - a[1].length) : [];
  const latestGap = gaps[0];

  return (
    <>
      {header}
      <div className="grid g4 mb">
        <Stat icon="target" label="Best match score" value={best ? num(best.score) : '—'} sub={best?.job.title} />
        <Stat icon="columns" tone="teal" label="Gap analyses" value={gaps.length} sub={latestGap ? `Last ${relTime(latestGap.created_at)}` : 'None yet'} />
        <Stat icon="route" tone="purple" label="Roadmaps" value={roadmaps.length} sub={roadmaps[0] ? `${roadmaps[0].timeframe_weeks}-week plan` : 'None yet'} />
        <Stat icon="briefcase" tone="orange" label="Applications" value={apps.length} sub={`${(byStatus.shortlisted || []).length} shortlisted`} />
      </div>

      <div className="grid g-2-1 mb">
        <Card title="Match score history" sub="Each bar is one gap analysis · click to open">
          {history.length ? (
            <ColumnChart items={history.map((g) => ({ label: g.job.title, value: g.score, id: g.id }))} onSelect={(it) => navigate(`/gap/${it.id}`)} />
          ) : <Empty icon="columns" title="No analyses yet" text="Compare your CV with a job to see your score." action={<Button to="/gap">Run a gap analysis</Button>} />}
        </Card>
        <Card title="Applications" sub="By recruiter decision">
          {apps.length ? (
            <Donut items={[
              { label: 'Submitted', value: (byStatus.submitted || []).length, color: COLORS.must },
              { label: 'Shortlisted', value: (byStatus.shortlisted || []).length, color: COLORS.green },
              { label: 'Rejected', value: (byStatus.rejected || []).length, color: '#f87171' },
            ]} sub="applications" />
          ) : <Empty icon="briefcase" title="No applications yet" action={<Button variant="secondary" to="/recommendations">Find matching jobs</Button>} />}
        </Card>
      </div>

      <div className="grid g-2-1 mb">
        <Card title="Your skill profile" sub={latest ? `${latest.skills.length} skills from your latest CV · ${latest.total_years_experience != null ? `${num(latest.total_years_experience, 1)} years experience` : 'experience not stated'}` : ''}
          actions={<Button variant="ghost" size="sm" to="/documents">Review profile</Button>}>
          <div className="grid g2">
            <BarList items={skillsByCat.map(([c, xs]) => ({ label: c, value: xs.length }))} color={COLORS.experience} />
            <div>
              <div className="mini-label">Strongest evidence</div>
              <div className="chips">{latest?.skills.slice(0, 14).map((s) => <span className="chip match" key={s.key} title={s.evidence}>{s.name}</span>)}</div>
            </div>
          </div>
        </Card>
        <Card title="Next steps">
          <div className="stack-sm">
            {latestGap ? (
              <button className="list-btn" onClick={() => navigate(`/gap/${latestGap.id}`)}>
                <span className="row" style={{ flexWrap: 'nowrap' }}><ScoreRing value={latestGap.score} size={44} stroke={5} />
                  <span><b>{latestGap.job.title}</b><br /><span className="small muted">Latest analysis · turn its gaps into a plan</span></span></span>
                <Icon name="arrowRight" />
              </button>
            ) : null}
            {roadmaps[0] && (
              <button className="list-btn" onClick={() => navigate(`/roadmap/${roadmaps[0].id}`)}>
                <span><b>Continue your {roadmaps[0].timeframe_weeks}-week roadmap</b><br /><span className="small muted">Created {relTime(roadmaps[0].created_at)}</span></span><Icon name="arrowRight" />
              </button>
            )}
            <button className="list-btn" onClick={() => navigate('/recommendations')}>
              <span><b>See jobs that fit your CV</b><br /><span className="small muted">Ranked by your verified skills</span></span><Icon name="arrowRight" />
            </button>
            <button className="list-btn" onClick={() => navigate('/jobs')}>
              <span><b>Browse the job board</b><br /><span className="small muted">Open public roles</span></span><Icon name="arrowRight" />
            </button>
          </div>
        </Card>
      </div>

      <Card title="Recent analyses" pad={false} actions={<Button variant="ghost" size="sm" to="/history">View all</Button>}>
        {gaps.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Role</th><th>Company</th><th>Score</th><th>Mode</th><th>When</th></tr></thead>
              <tbody>
                {gaps.slice(0, 6).map((g) => (
                  <tr key={g.id} className="click" onClick={() => navigate(`/gap/${g.id}`)}>
                    <td className="strong">{g.job.title}</td><td className="muted">{g.job.company || 'Pasted JD'}</td>
                    <td><b>{num(g.score)}</b><span className="muted">/100</span></td>
                    <td>{g.degraded ? <Badge tone="amber">Fallback</Badge> : <Badge tone="indigo">AI</Badge>}</td>
                    <td className="muted">{relTime(g.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="card-body muted">No analyses yet.</div>}
      </Card>
      {apps.length > 0 && (
        <Card title="My applications" className="mt" pad={false}>
          <table className="table">
            <thead><tr><th>Role</th><th>Company</th><th>Status</th><th>Applied</th></tr></thead>
            <tbody>{apps.slice(0, 6).map((a) => (
              <tr key={a.id}><td className="strong">{a.job.title}</td><td className="muted">{a.job.company}</td><td><StatusBadge status={a.status} /></td><td className="muted">{relTime(a.created_at)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
