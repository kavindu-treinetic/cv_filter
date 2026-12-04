import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { jobs } from '../api/jobsApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import { recruiter } from '../../recruiter/api/recruiterApi.js';
import { useSession } from '../../../shared/services/session.js';
import {
  Badge, Button, Card, Chips, Empty, ErrorBlock, Field, Icon, LoadingBlock, PageHeader, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { label, num, relTime } from '../../../shared/services/format.js';

const SIZE = 12;

export default function JobsPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const [level, setLevel] = useState('');
  const selectedId = params.get('job');

  const list = useAsync(async () => (await jobs.list({ q: query, page, size: SIZE })).data, [query, page]);
  const extras = useAsync(async () => (user.role === 'applicant'
    ? { profiles: (await profiles.list()).data, own: new Set() }
    : { profiles: [], own: new Set((await recruiter.jobs()).data.map((j) => j.id)) }), []);
  const detail = useAsync(async () => (selectedId ? (await jobs.detail(selectedId)).data : null), [selectedId]);

  useEffect(() => {
    if (!selectedId && list.data?.items[0]) setParams({ job: list.data.items[0].id }, { replace: true });
  }, [list.data, selectedId, setParams]);

  const items = (list.data?.items || []).filter((j) => (!type || j.employment_type === type) && (!level || j.seniority === level));
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / SIZE)) : 1;

  return (
    <>
      <PageHeader title="Job board" subtitle={`${list.data?.total ?? '…'} open roles${user.role === 'applicant' ? ' · apply with an analysed CV' : ''}`} />
      <Card className="mb">
        <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(q); }}>
          <div style={{ flex: 1, minWidth: 240, position: 'relative' }}>
            <Icon name="search" size={17} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 38 }} placeholder="Search title, company or skill (e.g. Kafka)" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="select" style={{ width: 170 }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>{['full_time', 'part_time', 'contract', 'internship'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </select>
          <select className="select" style={{ width: 160 }} value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All levels</option>{['intern', 'junior', 'mid', 'senior', 'lead'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </select>
          <Button type="submit" icon="search">Search</Button>
        </form>
      </Card>

      <div className="grid g-1-2" style={{ alignItems: 'start' }}>
        <div className="stack-sm">
          {list.loading ? <Card><LoadingBlock rows={5} /></Card> : list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : items.length ? items.map((j) => (
            <div key={j.id} className={`card job-card ${selectedId === j.id ? 'sel' : ''}`} onClick={() => setParams({ job: j.id })}
              role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setParams({ job: j.id })}>
              <div className="between" style={{ alignItems: 'flex-start' }}>
                <div><h3>{j.title}</h3><div className="small muted">{j.company}</div></div>
                {j.seniority && <Badge tone="indigo">{label(j.seniority)}</Badge>}
              </div>
              <div className="job-meta">
                {j.location && <span><Icon name="pin" size={14} />{j.location}</span>}
                {j.employment_type && <span><Icon name="briefcase" size={14} />{label(j.employment_type)}</span>}
                <span><Icon name="clock" size={14} />{relTime(j.created_at)}</span>
              </div>
              <Chips items={j.requirements.filter((r) => r.importance === 'must_have').map((r) => r.name)} max={5} />
            </div>
          )) : <Card><Empty icon="search" title="No jobs found" text="Try a different search or filter." /></Card>}
          {pages > 1 && (
            <div className="between">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="small muted">Page {page} of {pages}</span>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </div>

        <div style={{ position: 'sticky', top: 20 }}>
          {detail.loading && selectedId ? <Card><LoadingBlock rows={6} /></Card> : detail.data ? (
            <JobDetail job={detail.data} user={user} extras={extras.data} onAnalyse={() => navigate(`/gap?job=${detail.data.id}`)} />
          ) : <Card><Empty icon="briefcase" title="Select a job" text="Pick a role on the left to see its requirements." /></Card>}
        </div>
      </div>
    </>
  );
}

function JobDetail({ job, user, extras, onAnalyse }) {
  const [pid, setPid] = useState('');
  const [applied, setApplied] = useState(false);
  const { busy, run, take } = useAction();
  const must = job.requirements.filter((r) => r.importance === 'must_have');
  const nice = job.requirements.filter((r) => r.importance === 'nice_to_have');
  const profileId = pid || extras?.profiles[0]?.id || '';

  async function apply() {
    const r = await run(async () => {
      if (!profileId) throw new Error('Upload and analyse a CV first (Documents page).');
      return take(await jobs.apply(job.id, profileId));
    }, { success: 'Application submitted' });
    if (r) setApplied(true);
  }

  return (
    <Card>
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ fontSize: 22 }}>{job.title}</h2>
          <div className="job-meta mt-sm">
            <span><Icon name="briefcase" size={14} />{job.company}</span>
            {job.location && <span><Icon name="pin" size={14} />{job.location}</span>}
            {job.employment_type && <span>{label(job.employment_type)}</span>}
            {job.min_total_years ? <span>{num(job.min_total_years)}+ years</span> : null}
          </div>
        </div>
        {job.seniority && <Badge tone="indigo">{label(job.seniority)}</Badge>}
      </div>

      <div className="grid g2 mt" style={{ gap: 16 }}>
        <div><div className="mini-label">Must-have ({must.length})</div><Chips items={must.map((r) => `${r.name}${r.min_years ? ` · ${num(r.min_years)}y` : ''}`)} tone="missing" /></div>
        <div><div className="mini-label">Nice-to-have ({nice.length})</div><Chips items={nice.map((r) => r.name)} /></div>
      </div>

      <div className="mini-label mt">Description</div>
      <div className="desc">{job.description}</div>

      {user.role === 'applicant' ? (
        <div className="callout gray mt">
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Field label="Apply with">
                <select className="select" value={profileId} onChange={(e) => setPid(e.target.value)}>
                  {!extras?.profiles.length && <option value="">No analysed CV yet</option>}
                  {extras?.profiles.map((p) => <option key={p.id} value={p.id}>{p.file_name || p.label} · {p.skill_count} skills</option>)}
                </select>
              </Field>
            </div>
            <Button variant="secondary" icon="columns" onClick={onAnalyse}>Analyse my fit</Button>
            {applied ? <Badge tone="green" icon="check">Applied</Badge> : <Button loading={busy} onClick={apply}>Apply</Button>}
          </div>
          {!extras?.profiles.length && <p className="small muted mt-sm">No CV yet: <Link to="/documents">upload one</Link> first.</p>}
        </div>
      ) : extras?.own.has(job.id) ? (
        <div className="row mt"><Button icon="edit" to={`/postings/${job.id}`}>Manage this job</Button><Button variant="secondary" icon="chart" to={`/evaluate?job=${job.id}`}>Evaluate candidates</Button></div>
      ) : <p className="small muted mt">Posted by another company.</p>}
    </Card>
  );
}
