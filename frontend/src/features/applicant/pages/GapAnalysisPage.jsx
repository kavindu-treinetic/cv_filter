import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { applicant } from '../api/applicantApi.js';
import { files } from '../../files/api/filesApi.js';
import { jobs } from '../../jobs/api/jobsApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import CvPicker from './CvPicker.jsx';
import { Meter } from '../../../shared/components/charts.jsx';
import {
  AiProgress, Badge, Banner, Button, Card, ErrorBlock, Field, FileDrop, FilePill, Icon, ImportanceBadge, LoadingBlock,
  PageHeader, Segmented, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { COLORS, fmtSize, label, num, relTime, shortId, validateFile } from '../../../shared/services/format.js';

export default function GapAnalysisPage() {
  const { id } = useParams();
  return id ? <GapDetail id={id} key={id} /> : <NewAnalysis />;
}

/* ------------------------------------------------------------------ new */
function NewAnalysis() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [ps, js] = await Promise.all([profiles.list(), jobs.list({ size: 100 })]);
    return { profiles: ps.data, jobs: js.data.items };
  }, []);
  const [profileId, setProfileId] = useState('');
  const [source, setSource] = useState(params.get('job') ? 'job' : 'job');
  const [jobId, setJobId] = useState(params.get('job') || '');
  const [q, setQ] = useState('');
  const [jdText, setJdText] = useState('');
  const [jdFile, setJdFile] = useState(null);
  const { busy, run, take } = useAction();

  const pid = profileId || data?.profiles[0]?.id || '';
  const filtered = useMemo(() => (data?.jobs || []).filter((j) => `${j.title} ${j.company} ${j.requirements.map((r) => r.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  async function analyse() {
    const result = await run(async () => {
      if (!pid) throw new Error('Choose or upload a CV first.');
      let target;
      if (source === 'job') {
        if (!jobId) throw new Error('Choose a target job.');
        target = { job_id: jobId };
      } else if (source === 'text') {
        if (jdText.trim().length < 30) throw new Error('Paste at least 30 characters of the job description.');
        target = { jd_text: jdText.trim() };
      } else {
        const f = take(await files.upload(validateFile(jdFile), 'jd'));
        target = { jd_file_id: f.id };
      }
      return take(await applicant.gap({ profile_id: pid, ...target }));
    });
    if (result) navigate(`/gap/${result.id}`);
  }

  return (
    <>
      <PageHeader crumbs={[{ label: 'Applicant', to: '/' }, { label: 'Gap analysis' }]} title="New gap analysis"
        subtitle="Compare your CV with a target role: every match is backed by a quote from your CV." />
      {loading ? <Card><LoadingBlock rows={4} /></Card> : error ? <ErrorBlock error={error} onRetry={reload} /> : (
        <div className="grid g2">
          <Card eyebrow="Step 1" title="Your CV">
            <CvPicker items={data.profiles} value={pid} onChange={setProfileId}
              onCreated={(p) => setData((d) => ({ ...d, profiles: [{ ...p, skill_count: p.skills.length, file_name: null }, ...d.profiles] }))} />
          </Card>
          <Card eyebrow="Step 2" title="Target job description">
            <div className="stack-sm">
              <Segmented value={source} onChange={setSource} options={[
                { value: 'job', label: 'Published job' }, { value: 'text', label: 'Paste text' }, { value: 'file', label: 'Upload JD' }]} />
              {source === 'job' && (
                <>
                  <input className="input" placeholder="Search by title, company or skill" value={q} onChange={(e) => setQ(e.target.value)} />
                  <div className="stack-sm" style={{ maxHeight: 330, overflowY: 'auto', paddingRight: 4 }}>
                    {filtered.map((j) => (
                      <button key={j.id} type="button" className={`list-btn ${jobId === j.id ? 'on' : ''}`} onClick={() => setJobId(j.id)}>
                        <span><b>{j.title}</b><br /><span className="small muted">{j.company} · {j.location} · {j.requirements.filter((r) => r.importance === 'must_have').length} must-haves</span></span>
                        {jobId === j.id && <Icon name="checkCircle" style={{ color: 'var(--primary)' }} />}
                      </button>
                    ))}
                    {!filtered.length && <p className="muted small">No open jobs match “{q}”.</p>}
                  </div>
                </>
              )}
              {source === 'text' && (
                <Field label="Job description" hint={`${jdText.length.toLocaleString()} / 15,000 characters`}>
                  <textarea className="textarea" rows={12} maxLength={15000} value={jdText} onChange={(e) => setJdText(e.target.value)}
                    placeholder="Paste the full job description, including requirements and nice-to-haves…" />
                </Field>
              )}
              {source === 'file' && (jdFile
                ? <FilePill name={jdFile.name} sub={fmtSize(jdFile.size)} onRemove={() => setJdFile(null)} />
                : <FileDrop onFiles={(fs) => fs[0] && setJdFile(fs[0])} title="Drop the job description here" />)}
            </div>
          </Card>
        </div>
      )}
      <div className="mt row" style={{ justifyContent: 'flex-end' }}>
        <div style={{ flex: 1 }}><AiProgress active={busy} title="Comparing your CV with the role…" detail="Scores are computed from your verified skills; the AI writes the explanations" /></div>
        <Button size="lg" icon="sparkles" loading={busy} onClick={analyse} disabled={loading}>Analyse career gaps</Button>
      </div>
    </>
  );
}

/* --------------------------------------------------------------- detail */
const TIMEFRAMES = [{ value: '4', label: '4 weeks' }, { value: '12', label: '3 months' }, { value: '26', label: '6 months' }, { value: 'custom', label: 'Custom' }];

function GapDetail({ id }) {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(async () => {
    const gap = (await applicant.gapDetail(id)).data;
    const [ps, job] = await Promise.all([profiles.list(), jobs.detail(gap.job.id).catch(() => null)]);
    return { gap, profile: ps.data.find((p) => p.id === gap.profile_id), job: job?.data };
  }, [id]);
  const [tf, setTf] = useState('12');
  const [custom, setCustom] = useState(8);
  const [hours, setHours] = useState(8);
  const rerun = useAction();
  const road = useAction();

  if (loading) return <Card><LoadingBlock rows={6} /></Card>;
  if (error) return <ErrorBlock error={error} onRetry={reload} />;
  const { gap, profile, job } = data;
  const b = gap.match.breakdown;
  const have = gap.have.filter((i) => i.status === 'match');
  const missing = gap.have_not.filter((i) => i.status === 'missing');
  const partial = gap.have.filter((i) => i.status === 'partial');
  const critical = missing.filter((i) => i.importance === 'must_have').length;
  const gapsCount = missing.length + partial.length;
  const pasted = job?.visibility === 'private';

  async function rerunAnalysis() {
    const r = await rerun.run(async () => rerun.take(await applicant.gap({ profile_id: gap.profile_id, job_id: gap.job.id })));
    if (r) { if (r.id === id) reload(); else navigate(`/gap/${r.id}`); }
  }
  async function generate() {
    const weeks = tf === 'custom' ? Number(custom) : Number(tf);
    const r = await road.run(async () => {
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new Error('Timeframe must be 1–52 weeks.');
      if (!Number.isInteger(Number(hours)) || hours < 1 || hours > 40) throw new Error('Hours per week must be 1–40.');
      return road.take(await applicant.roadmap({ gap_analysis_id: id, timeframe_weeks: weeks, hours_per_week: Number(hours) }));
    });
    if (r) navigate(`/roadmap/${r.id}`);
  }

  return (
    <>
      <PageHeader crumbs={[{ label: 'Applicant', to: '/' }, { label: 'Analyses', to: '/history' }, { label: shortId(id) }]}
        title="Gap analysis"
        subtitle={<>Your CV against <b>{gap.job.title}</b> · analysed {relTime(gap.created_at)}</>}
        actions={<>
          <Button variant="secondary" icon="refresh" loading={rerun.busy} onClick={rerunAnalysis}>Re-run analysis</Button>
          <Button icon="plus" to="/gap">New analysis</Button>
        </>} />

      {gap.degraded && <div className="mb"><Banner tone="warn" title="Standard explanations">The AI was unavailable, so explanations use templates. Scores and evidence are unaffected.</Banner></div>}

      <div className="grid g3 mb">
        <Card eyebrow="Your CV">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <div className="file-ico">{(profile?.file_name || 'cv').split('.').pop()}</div>
            <div style={{ minWidth: 0 }}>
              <div className="strong" style={{ fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{profile?.file_name || profile?.label || 'CV'}</div>
              <div className="small muted">{profile ? `${profile.skill_count} skills extracted` : ''}{profile?.total_years_experience != null ? ` · ${num(profile.total_years_experience, 1)} yrs experience` : ''}</div>
            </div>
          </div>
          <Link to="/documents" className="small" style={{ display: 'inline-block', marginTop: 14, textDecoration: 'underline' }}>Review extracted profile</Link>
        </Card>
        <Card eyebrow="Target job description">
          <div className="strong" style={{ fontSize: 17 }}>{gap.job.title}</div>
          <div className="small muted">{pasted ? 'Your pasted / uploaded JD' : `${gap.job.company || ''}${gap.job.location ? ` · ${gap.job.location}` : ''}`} · {b.must_have_total} must-have · {b.nice_to_have_total} nice-to-have</div>
          <div className="row mt-sm">
            {gap.job.seniority && <Badge tone="indigo">{label(gap.job.seniority)}</Badge>}
            {job?.min_total_years ? <Badge>{num(job.min_total_years)}+ yrs</Badge> : null}
          </div>
          {!pasted && <Link to={`/jobs?job=${gap.job.id}`} className="small" style={{ display: 'inline-block', marginTop: 12, textDecoration: 'underline' }}>View job posting</Link>}
        </Card>
        <Card>
          <div className="between" style={{ alignItems: 'flex-start' }}>
            <div className="eyebrow" style={{ marginTop: 10 }}>Match score</div>
            <div className="score-big">{num(gap.match.score)}<small>/100</small></div>
          </div>
          <div className="mt-sm">
            <Meter label={`Must-have (${num(b.must_have_max)})`} value={b.must_have} max={b.must_have_max} display={num(b.must_have)} />
            <Meter label={`Nice-to-have (${num(b.nice_to_have_max)})`} value={b.nice_to_have} max={b.nice_to_have_max} color={COLORS.nice} display={num(b.nice_to_have)} />
            <Meter label={`Experience (${num(b.experience_max)})`} value={b.experience} max={b.experience_max} color={COLORS.experience} display={num(b.experience)} />
            {b.penalty > 0 && <Meter label="Must-have penalty" value={b.penalty} max={100} color="#f87171" display={`−${num(b.penalty)}`} />}
          </div>
        </Card>
      </div>

      <div className="grid g2 mb" style={{ alignItems: 'start' }}>
        <div className="panel have">
          <div className="panel-head"><h2><Icon name="checkCircle" size={22} />What you have</h2>
            <span className="count">{b.must_have_matched} of {b.must_have_total} must-haves</span></div>
          {have.map((it) => (
            <div className="item" key={it.requirement_key}>
              <div className="item-top"><h3>{it.requirement_name}</h3>
                <Badge tone="teal">{it.importance === 'must_have' ? 'Must-have' : 'Nice-to-have'}</Badge></div>
              {it.evidence && <div className="quote">“{it.evidence}”</div>}
              <p className="small muted mt-sm">{it.explanation}</p>
              <div className="evidence-ok"><Icon name="check" size={14} />Evidence found in CV text</div>
            </div>
          ))}
          {!have.length && <div className="item muted">No requirement is fully matched yet.</div>}
        </div>

        <div className="panel havent">
          <div className="panel-head"><h2><Icon name="alert" size={22} />What you haven’t</h2>
            <span className="count">{critical} critical · {missing.length - critical} minor</span></div>
          {missing.map((it) => (
            <div className="item" key={it.requirement_key}>
              <div className="item-top"><h3>{it.requirement_name}</h3><ImportanceBadge importance={it.importance} /></div>
              <p style={{ marginTop: 6, color: 'var(--text-2)' }}>{it.explanation}</p>
              {it.min_years ? <div className="transfer">Role asks for <b>{num(it.min_years)}+ years</b></div> : null}
            </div>
          ))}
          {!missing.length && <div className="item muted">Nothing missing: every requirement is at least partly evidenced.</div>}
        </div>
      </div>

      {partial.length > 0 && (
        <Card className="mb" title={<span style={{ color: 'var(--purple)' }}>Partial matches</span>}
          actions={<span className="small muted">Something is there, something is lacking</span>}>
          <div className="grid g2">
            {partial.map((it) => (
              <div className="partial-card" key={it.requirement_key}>
                <div className="between"><h3>{it.requirement_name}</h3><ImportanceBadge importance={it.importance} /></div>
                <p><b>Have:</b> {it.reason_code === 'related' ? `${it.cv_skill_name} (related skill)` : `${it.requirement_name}, but fewer years than required`}</p>
                {it.evidence && <p className="quote small">“{it.evidence}”</p>}
                <p className="mt-sm"><b>Missing:</b> {it.reason_code === 'years_below_min' ? `${num(it.min_years)}+ years of ${it.requirement_name}` : it.requirement_name} · {it.explanation}</p>
                {it.reason_code === 'related' && <div className="transfer">Transferable from <b>{it.cv_skill_name}</b></div>}
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="mb" title="Summary"><p style={{ color: 'var(--text-2)', lineHeight: 1.7 }}>{gap.summary}</p></Card>

      <div className="cta-dark no-print">
        <div>
          <h2>{gapsCount ? `Turn ${gapsCount === 1 ? 'this gap' : `these ${gapsCount} gaps`} into a plan` : 'Deepen your strongest skills'}</h2>
          <p>Pick a timeframe. Critical gaps are scheduled first, then partial matches and nice-to-haves.</p>
        </div>
        <div className="row" style={{ gap: 14 }}>
          <Segmented dark value={tf} onChange={setTf} options={TIMEFRAMES} />
          {tf === 'custom' && <label>Weeks<input className="input" type="number" min={1} max={52} value={custom} onChange={(e) => setCustom(e.target.value)} /></label>}
          <label>Hours / week<input className="input" type="number" min={1} max={40} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
          <Button variant="light" size="lg" loading={road.busy} onClick={generate}>Generate roadmap</Button>
        </div>
      </div>
      <div className="mt"><AiProgress active={road.busy} title="Planning your roadmap…" detail="Phases and weeks are fixed by code; the AI writes goals, activities and projects" /></div>
    </>
  );
}
