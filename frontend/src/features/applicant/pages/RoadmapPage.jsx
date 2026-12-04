import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { applicant } from '../api/applicantApi.js';
import {
  AiProgress, Badge, Banner, Button, Card, Empty, ErrorBlock, Field, Icon, LoadingBlock, PageHeader, Segmented,
  useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { ScoreRing } from '../../../shared/components/charts.jsx';
import { addDays, download, fmtDate, fmtShort, num, relTime, shortId } from '../../../shared/services/format.js';

export default function RoadmapPage() {
  const { id } = useParams();
  return id ? <RoadmapDetail id={id} key={id} /> : <RoadmapIndex />;
}

/* ---------------------------------------------------------------- index */
function RoadmapIndex() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(async () => {
    const [r, g] = await Promise.all([applicant.roadmaps(), applicant.gaps()]);
    return { roadmaps: r.data, gaps: g.data };
  }, []);
  return (
    <>
      <PageHeader title="Upskilling roadmaps" subtitle="Time-bound learning plans generated from your gap analyses."
        actions={<Button icon="columns" to="/gap">New gap analysis</Button>} />
      {loading ? <Card><LoadingBlock /></Card> : error ? <ErrorBlock error={error} onRetry={reload} /> : (
        <div className="grid g2">
          <Card title="Your roadmaps" pad={!data.roadmaps.length}>
            {data.roadmaps.length ? (
              <table className="table">
                <thead><tr><th>Plan</th><th>Hours / week</th><th>Created</th></tr></thead>
                <tbody>{data.roadmaps.map((r) => (
                  <tr key={r.id} className="click" onClick={() => navigate(`/roadmap/${r.id}`)}>
                    <td className="strong">{r.timeframe_weeks}-week roadmap {r.degraded && <Badge tone="amber">Fallback</Badge>}</td>
                    <td>{r.hours_per_week} h</td><td className="muted">{relTime(r.created_at)}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty icon="route" title="No roadmaps yet" text="Open a gap analysis and choose a timeframe to generate one." />}
          </Card>
          <Card title="Plan from an analysis" sub="Pick the role you want to grow towards">
            <div className="stack-sm">
              {data.gaps.slice(0, 8).map((g) => (
                <button key={g.id} className="list-btn" onClick={() => navigate(`/gap/${g.id}`)}>
                  <span className="row" style={{ flexWrap: 'nowrap' }}><ScoreRing value={g.score} size={42} stroke={5} />
                    <span><b>{g.job.title}</b><br /><span className="small muted">{g.job.company || 'Pasted JD'} · {relTime(g.created_at)}</span></span></span>
                  <Icon name="arrowRight" />
                </button>
              ))}
              {!data.gaps.length && <p className="muted">Run a gap analysis first.</p>}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

/* --------------------------------------------------------------- detail */
const TF = [{ value: '4', label: '4 weeks' }, { value: '12', label: '3 months' }, { value: '26', label: '6 months' }, { value: 'custom', label: 'Custom' }];

function nextMonday() {
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

function RoadmapDetail({ id }) {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(async () => {
    const road = (await applicant.roadmapDetail(id)).data;
    const gap = (await applicant.gapDetail(road.gap_analysis_id)).data;
    return { road, gap };
  }, [id]);
  const [tf, setTf] = useState(null);
  const [custom, setCustom] = useState(8);
  const [hours, setHours] = useState(null);
  const [start, setStart] = useState(nextMonday());
  const regen = useAction();

  const analysis = useMemo(() => {
    if (!data) return null;
    const { road, gap } = data;
    const gapItems = gap.have_not; // missing + partial
    const importance = Object.fromEntries([...gap.have, ...gap.have_not].map((i) => [i.requirement_key, i.importance]));
    const gapKeys = new Set(gapItems.map((i) => i.requirement_key));
    const critical = new Set(gapItems.filter((i) => i.importance === 'must_have').map((i) => i.requirement_key));
    const scheduled = new Set(road.phases.flatMap((p) => p.focus_skills.map((f) => f.key)));
    const weeks = road.phases.flatMap((p) => Array.from({ length: p.week_end - p.week_start + 1 }, (_, i) => p.week_start + i));
    const contiguous = weeks.length === road.timeframe_weeks && weeks.every((w, i) => w === i + 1);
    const totalHours = road.phases.reduce((s, p) => s + (p.week_end - p.week_start + 1) * road.hours_per_week, 0);
    return {
      importance, gapKeys, critical, scheduled, contiguous, totalHours,
      covered: [...gapKeys].filter((k) => scheduled.has(k)).length,
      criticalOk: [...critical].every((k) => scheduled.has(k)),
    };
  }, [data]);

  if (loading) return <Card><LoadingBlock rows={6} /></Card>;
  if (error) return <ErrorBlock error={error} onRetry={reload} />;
  const { road, gap } = data;
  const a = analysis;
  const tfValue = tf ?? (TF.some((t) => t.value === String(road.timeframe_weeks)) ? String(road.timeframe_weeks) : 'custom');
  const hpw = hours ?? road.hours_per_week;
  const startDate = new Date(`${start}T00:00:00`);

  async function regenerate() {
    const weeks = tfValue === 'custom' ? Number(custom) : Number(tfValue);
    const r = await regen.run(async () => {
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new Error('Timeframe must be 1–52 weeks.');
      return regen.take(await applicant.roadmap({ gap_analysis_id: road.gap_analysis_id, timeframe_weeks: weeks, hours_per_week: Number(hpw) }));
    });
    if (r) navigate(`/roadmap/${r.id}`);
  }

  function exportMarkdown() {
    const lines = [`# Upskilling roadmap: ${road.job_title}`, '',
      `${road.timeframe_weeks} weeks · ${road.hours_per_week} h/week · starts ${fmtDate(startDate)}`, ''];
    road.phases.forEach((p) => {
      lines.push(`## Weeks ${p.week_start}–${p.week_end} (${fmtShort(addDays(startDate, (p.week_start - 1) * 7))} – ${fmtShort(addDays(startDate, p.week_end * 7 - 1))}): ${p.focus_skills.map((f) => f.name).join(', ')}`, '');
      lines.push('**Goals**', ...p.objectives.map((o) => `- ${o}`), '', '**Activities / resources**', ...p.activities.map((o) => `- ${o}`), '');
      lines.push(`**Milestone project:** ${p.project}`, '', `**Checkpoint:** ${p.milestone}`, '');
    });
    download(`roadmap-${road.timeframe_weeks}w.md`, lines.join('\n'));
  }

  return (
    <>
      <PageHeader back={{ to: `/gap/${road.gap_analysis_id}`, label: `Back to gap analysis ${shortId(road.gap_analysis_id)}` }}
        title="Upskilling roadmap"
        subtitle={<>Toward <b>{road.job_title}</b> · gaps ordered by severity: critical first</>}
        actions={<><Button variant="secondary" icon="download" onClick={exportMarkdown}>Export Markdown</Button>
          <Button variant="secondary" icon="file" onClick={() => window.print()}>Export PDF</Button></>} />

      <Card className="mb no-print">
        <div className="row" style={{ alignItems: 'flex-end', gap: 22 }}>
          <Field label="Timeframe"><Segmented value={tfValue} onChange={setTf} options={TF} /></Field>
          {tfValue === 'custom' && <Field label="Weeks"><input className="input" type="number" min={1} max={52} style={{ width: 100 }} value={custom} onChange={(e) => setCustom(e.target.value)} /></Field>}
          <Field label="Hours per week"><input className="input" type="number" min={1} max={40} style={{ width: 120 }} value={hpw} onChange={(e) => setHours(e.target.value)} /></Field>
          <Field label="Start date"><input className="input" type="date" style={{ width: 190 }} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <div style={{ marginLeft: 'auto' }}><Button loading={regen.busy} icon="refresh" onClick={regenerate}>Regenerate plan</Button></div>
        </div>
        <div className="mt-sm"><AiProgress active={regen.busy} title="Rebuilding your plan…" /></div>
      </Card>

      <div className="mb">
        <Banner tone={a.covered === a.gapKeys.size ? 'info' : 'warn'}
          title={a.gapKeys.size ? `Covers ${a.covered} of ${a.gapKeys.size} gaps` : 'No gaps: this plan deepens your must-have skills'}>
          {a.totalHours} of {road.timeframe_weeks * road.hours_per_week} available hours scheduled. Critical gaps come first.
          {road.degraded && ' The AI was unavailable, so phase content uses a standard template.'}
        </Banner>
      </div>

      <div className="grid g-2-1" style={{ alignItems: 'start' }}>
        <div className="timeline">
          {road.phases.map((p, i) => {
            const isCritical = p.focus_skills.some((f) => a.critical.has(f.key));
            const isGap = p.focus_skills.some((f) => a.gapKeys.has(f.key));
            const weeks = p.week_end - p.week_start + 1;
            return (
              <div className="tl-row" key={i}>
                <div className="tl-when">
                  <b>Wk {p.week_start}{p.week_end !== p.week_start ? `–${p.week_end}` : ''}</b>
                  <span>{weeks * road.hours_per_week} h · {fmtShort(addDays(startDate, (p.week_start - 1) * 7))}</span>
                </div>
                <div className="tl-rail"><i /></div>
                <div className="card card-pad tl-card">
                  <div className="between" style={{ alignItems: 'flex-start' }}>
                    <h3 style={{ fontSize: 18 }}>{p.focus_skills.map((f) => f.name).join(' & ') || 'Consolidation'}</h3>
                    {isCritical ? <Badge tone="orange">Critical</Badge> : isGap ? <Badge>Minor</Badge> : <Badge tone="teal">Deepen</Badge>}
                  </div>
                  <div className="grid g2 mt-sm" style={{ gap: 16 }}>
                    <div><div className="mini-label">Goals</div><ul className="dotlist">{p.objectives.map((o, j) => <li key={j}>{o}</li>)}</ul></div>
                    <div><div className="mini-label">Activities & resources</div><ul className="dotlist">{p.activities.map((o, j) => <li key={j}>{o}</li>)}</ul></div>
                    <div className="callout indigo"><b>Milestone project:</b> {p.project}</div>
                    <div className="callout gray"><b>Checkpoint:</b> {p.milestone}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="stack">
          <Card>
            <div className="grid g2" style={{ gap: 18 }}>
              <div><div className="stat-value">{road.timeframe_weeks}</div><div className="stat-label">weeks</div></div>
              <div><div className="stat-value">{a.totalHours} h</div><div className="stat-label">total effort</div></div>
              <div><div className="stat-value">{a.covered}/{a.gapKeys.size}</div><div className="stat-label">gaps covered</div></div>
              <div><div className="stat-value">{road.phases.length}</div><div className="stat-label">milestone projects</div></div>
            </div>
          </Card>
          <Card title="Plan checks">
            <ul className="checks">
              <Check ok={a.contiguous}>Weeks 1–{road.timeframe_weeks} covered, no gaps or overlaps</Check>
              <Check ok={a.criticalOk}>{a.critical.size ? 'Every critical gap is scheduled' : 'No critical gaps to schedule'}</Check>
              <Check ok={a.totalHours <= road.timeframe_weeks * road.hours_per_week}>Hours within budget: {a.totalHours} of {road.timeframe_weeks * road.hours_per_week} h</Check>
              <Check ok={!road.degraded}>{road.degraded ? 'Standard template used (AI unavailable)' : 'Generated by gemma4:26b and validated'}</Check>
            </ul>
            <p className="small muted mt">The model suggests resource types and search phrases only. It never writes links.</p>
          </Card>
          <Card title="Based on">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <ScoreRing value={gap.match.score} size={56} stroke={6} />
              <div><b>{gap.job.title}</b><div className="small muted">Match {num(gap.match.score)}/100 · {gap.have_not.length} gaps · created {relTime(road.created_at)}</div></div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function Check({ ok, children }) {
  return <li><span className={`ck ${ok ? '' : 'bad'}`}><Icon name={ok ? 'check' : 'alert'} size={13} /></span>{children}</li>;
}
