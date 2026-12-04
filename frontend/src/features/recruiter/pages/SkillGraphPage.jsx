import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { recruiter } from '../api/recruiterApi.js';
import {
  Badge, Button, Card, Chips, Empty, ErrorBlock, Field, LoadingBlock, PageHeader, Segmented, useAsync,
} from '../../../shared/components/ui.jsx';
import { categoryColor, num, pct, relTime, shortId } from '../../../shared/services/format.js';


export default function SkillGraphPage() {
  const [params, setParams] = useSearchParams();
  const [scope, setScope] = useState('relevant');
  const [domain, setDomain] = useState('');
  const [sel, setSel] = useState(null);

  const jobs = useAsync(async () => (await recruiter.jobs()).data, []);
  const jobId = params.get('job') || jobs.data?.[0]?.id || '';
  const evalId = params.get('evaluation') || '';
  const evals = useAsync(async () => (jobId ? (await recruiter.evaluations(jobId)).data : []), [jobId]);
  const graph = useAsync(async () => (jobId
    ? (await recruiter.graph(jobId, { scope, ...(evalId ? { evaluation_id: evalId } : {}) })).data : null), [jobId, evalId, scope]);

  const model = useMemo(() => buildModel(graph.data), [graph.data]);
  useEffect(() => { setSel(null); setDomain(''); }, [graph.data]);

  const setQuery = (patch) => setParams({ ...Object.fromEntries(params), ...patch });
  const job = jobs.data?.find((j) => j.id === jobId);

  return (
    <>
      <PageHeader back={evalId ? { to: `/evaluations/${evalId}`, label: `Evaluation ${shortId(evalId)}` } : undefined}
        title="Skill knowledge graph"
        subtitle={model ? <>{job?.title} · {model.candidates.length} candidates · {model.skills.length} skills · {model.reqs.length} requirements. Click a node to inspect it.</> : 'Relationships between job requirements, candidate skills and competency domains.'} />

      <Card className="mb">
        <div className="row" style={{ alignItems: 'flex-end', gap: 18 }}>
          <Field label="Job">
            <select className="select" style={{ minWidth: 260 }} value={jobId} onChange={(e) => setParams({ job: e.target.value })}>
              {jobs.data?.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
            </select>
          </Field>
          <Field label="Candidates from">
            <select className="select" style={{ minWidth: 240 }} value={evalId} onChange={(e) => setQuery({ evaluation: e.target.value })}>
              <option value="">Latest finished evaluation (or applicants)</option>
              {evals.data?.filter((e) => e.status === 'done').map((e) => <option key={e.id} value={e.id}>Evaluation {shortId(e.id)} · {e.candidate_count} CVs · {relTime(e.created_at)}</option>)}
            </select>
          </Field>
          <Field label="Candidate skills shown">
            <Segmented value={scope} onChange={setScope} options={[{ value: 'relevant', label: 'Relevant to the role' }, { value: 'all', label: 'All skills' }]} />
          </Field>
        </div>
      </Card>

      {jobs.loading || graph.loading ? <Card><LoadingBlock rows={8} /></Card>
        : jobs.error || graph.error ? <ErrorBlock error={jobs.error || graph.error} onRetry={graph.reload} />
          : !jobs.data?.length ? <Card><Empty icon="briefcase" title="No jobs yet" action={<Button to="/postings?new=1">Post a job</Button>} /></Card>
            : !model ? null : (
              <>
                <div className="row mb" style={{ gap: 8 }}>
                  <button className={`btn btn-sm ${!domain ? 'btn-primary' : 'btn-secondary'}`} style={!domain ? { background: 'var(--navy)' } : {}} onClick={() => setDomain('')}>All competencies</button>
                  {model.domains.map((d) => (
                    <button key={d} className={`btn btn-sm ${domain === d ? 'btn-primary' : 'btn-secondary'}`} style={domain === d ? { background: 'var(--navy)' } : {}} onClick={() => setDomain(domain === d ? '' : d)}>{d}</button>
                  ))}
                </div>
                <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 340px', alignItems: 'start' }}>
                  <div className="card" style={{ overflow: 'hidden' }}>
                    {model.candidates.length ? <GraphCanvas model={model} domain={domain} sel={sel} onSelect={setSel} />
                      : <Empty icon="users" title="No candidates for this job yet" text="Run an evaluation or wait for applicants: the graph then shows who covers which requirement."
                        action={<Button to={`/evaluate?job=${jobId}`}>Evaluate candidates</Button>} />}
                    <div className="graph-legend legend">
                      <span><i style={{ background: '#4338ca', height: 2, width: 18, verticalAlign: 3 }} />Has skill (selected)</span>
                      <span><i style={{ background: '#cbd5e1', height: 2, width: 18, verticalAlign: 3 }} />Has skill</span>
                      <span><i style={{ background: 'repeating-linear-gradient(90deg,#d97706 0 3px,transparent 3px 6px)', height: 2, width: 18, verticalAlign: 3 }} />Related skills</span>
                      {model.domains.map((d) => <span key={d}><i style={{ background: categoryColor(d, model.domains)[1], borderRadius: '50%' }} />{d}</span>)}
                    </div>
                  </div>
                  <SidePanel model={model} sel={sel} onSelect={setSel} />
                </div>
              </>
            )}
    </>
  );
}

/* ------------------------------------------------------------ data model */
function buildModel(g) {
  if (!g) return null;
  const nodes = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  const skills = g.nodes.filter((n) => n.type === 'skill');
  const candidates = g.nodes.filter((n) => n.type === 'candidate').sort((a, b) => (b.data.score ?? 0) - (a.data.score ?? 0));
  const reqEdges = Object.fromEntries(g.edges.filter((e) => e.type === 'REQUIRES').map((e) => [e.target, e.data]));
  const reqs = skills.filter((s) => s.data.required)
    .sort((a, b) => (reqEdges[a.id]?.importance === 'must_have' ? 0 : 1) - (reqEdges[b.id]?.importance === 'must_have' ? 0 : 1));
  const others = skills.filter((s) => !s.data.required).sort((a, b) => b.data.held_by - a.data.held_by);
  const has = g.edges.filter((e) => e.type === 'HAS_SKILL');
  const related = g.edges.filter((e) => e.type === 'RELATED_TO');
  const domains = [...new Set(skills.map((s) => s.data.category))];
  return { nodes, skills, candidates, reqs, others, has, related, reqEdges, domains };
}

/* ---------------------------------------------------------------- canvas */
function GraphCanvas({ model, domain, sel, onSelect }) {
  const box = useRef(null);
  const [cw, setCw] = useState(820);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setCw(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const visible = (s) => !domain || s.data.category === domain;
  const reqs = model.reqs.filter(visible);
  const others = model.others.filter(visible).slice(0, 24);
  const cands = model.candidates;
  const W = Math.max(560, cw - 52);
  const perRow = Math.max(3, Math.floor(W / 150));
  const slot = W / perRow;
  const pos = {};
  // place a list in wrapped, centred rows; returns the y after the last row
  const place = (list, y0, gap) => {
    for (let r = 0; r * perRow < list.length; r += 1) {
      const row = list.slice(r * perRow, (r + 1) * perRow);
      const offset = ((perRow - row.length) * slot) / 2;
      row.forEach((n, i) => { pos[n.id] = { x: offset + (i + 0.5) * slot, y: y0 + r * gap }; });
    }
    return y0 + Math.max(0, Math.ceil(list.length / perRow) - 1) * gap;
  };
  const reqEnd = place(reqs, 64, 66);
  const skillLabelY = reqEnd + 62;
  const skillEnd = others.length ? place(others, skillLabelY + 40, 46) : skillLabelY - 30;
  const candLabelY = skillEnd + 70;
  const candEnd = place(cands, candLabelY + 50, 104);
  const H = candEnd + 76;
  const nodeW = Math.min(136, slot - 12);

  const active = new Set();
  if (sel) {
    active.add(sel);
    [...model.has, ...model.related].forEach((e) => { if (e.source === sel || e.target === sel) { active.add(e.source); active.add(e.target); } });
  }
  const dim = (id) => (sel && !active.has(id) ? 0.22 : 1);
  const total = cands.length;

  return (
    <div className="graph-box" ref={box}>
      <svg width={W} height={H} role="img" aria-label="Skill knowledge graph">
        <text x="0" y="18" fontSize="12" fontWeight="650" letterSpacing="1.2" fill="#475569">JOB REQUIREMENTS</text>
        {others.length > 0 && <text x="0" y={skillLabelY} fontSize="12" fontWeight="650" letterSpacing="1.2" fill="#475569">OTHER CANDIDATE SKILLS</text>}
        <text x="0" y={candLabelY} fontSize="12" fontWeight="650" letterSpacing="1.2" fill="#475569">CANDIDATES</text>

        {model.related.map((e, i) => pos[e.source] && pos[e.target] && (
          <line key={`r${i}`} x1={pos[e.source].x} y1={pos[e.source].y} x2={pos[e.target].x} y2={pos[e.target].y}
            stroke="#d97706" strokeDasharray="3 4" strokeWidth="1.5" opacity={sel ? (active.has(e.source) && active.has(e.target) ? 0.9 : 0.1) : 0.5} />
        ))}
        {model.has.map((e, i) => {
          const a = pos[e.source], b = pos[e.target];
          if (!a || !b) return null;
          const on = sel && (e.source === sel || e.target === sel);
          return <line key={`h${i}`} x1={a.x} y1={a.y - 24} x2={b.x} y2={b.y + (model.nodes[e.target].data.required ? 24 : 16)}
            stroke={on ? '#4338ca' : '#cbd5e1'} strokeWidth={on ? 2.2 : 1.1} opacity={sel && !on ? 0.1 : 0.85} />;
        })}

        {reqs.map((n) => {
          const p = pos[n.id];
          const [bg, fg] = categoryColor(n.data.category, model.domains);
          const imp = model.reqEdges[n.id]?.importance;
          return (
            <g key={n.id} className="graph-node" opacity={dim(n.id)} onClick={() => onSelect(sel === n.id ? null : n.id)}
              tabIndex={0} role="button" onKeyDown={(e) => e.key === 'Enter' && onSelect(n.id)}>
              <rect x={p.x - nodeW / 2} y={p.y - 24} width={nodeW} height={48} rx="10" fill={bg} stroke={sel === n.id ? '#0f172a' : fg}
                strokeWidth={sel === n.id ? 2.5 : 1.3} strokeDasharray={n.data.held_by ? undefined : '4 3'} />
              <text x={p.x} y={p.y - 3} textAnchor="middle" fontSize="13" fontWeight="650" fill={fg}>{trim(n.label, nodeW / 7.6)}</text>
              <text x={p.x} y={p.y + 14} textAnchor="middle" fontSize="11" fill={n.data.held_by ? fg : '#b91c1c'}>
                {n.data.held_by} / {total} covered{imp === 'must_have' ? ' · must' : ''}
              </text>
              <title>{`${n.label} · ${imp === 'must_have' ? 'must-have' : 'nice-to-have'} · ${n.data.category}`}</title>
            </g>
          );
        })}

        {others.map((n) => {
          const p = pos[n.id];
          const fg = categoryColor(n.data.category, model.domains)[1];
          return (
            <g key={n.id} className="graph-node" opacity={dim(n.id)} onClick={() => onSelect(sel === n.id ? null : n.id)}>
              <rect x={p.x - nodeW / 2} y={p.y - 16} width={nodeW} height={32} rx="16" fill="#fff" stroke={sel === n.id ? '#0f172a' : fg} strokeWidth={sel === n.id ? 2.2 : 1.4} />
              <circle cx={p.x - nodeW / 2 + 14} cy={p.y} r="4" fill={fg} />
              <text x={p.x + 6} y={p.y + 4} textAnchor="middle" fontSize="12.5" fill="#0f172a">{trim(n.label, (nodeW - 24) / 7)}</text>
              <title>{`${n.label} · ${n.data.category} · held by ${n.data.held_by}`}</title>
            </g>
          );
        })}

        {cands.map((n, i) => {
          const p = pos[n.id];
          const on = sel === n.id;
          return (
            <g key={n.id} className="graph-node" opacity={dim(n.id)} onClick={() => onSelect(on ? null : n.id)}>
              {on && <circle cx={p.x} cy={p.y} r="31" fill="#c7d2fe" />}
              <circle cx={p.x} cy={p.y} r="24" fill={on || i === 0 ? '#4338ca' : '#94a3b8'} />
              <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff">{String.fromCharCode(65 + (i % 26))}</text>
              <text x={p.x} y={p.y + 44} textAnchor="middle" fontSize="12.5" fontWeight="650" fill="#0f172a">{num(n.data.score)}</text>
              <text x={p.x} y={p.y + 60} textAnchor="middle" fontSize="11" fill="#64748b">{trim(n.label, 18)}</text>
              <title>{`${n.label} · score ${num(n.data.score)}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
const trim = (s, max) => (s.length > max ? `${s.slice(0, Math.max(3, Math.floor(max) - 1))}…` : s);

/* ------------------------------------------------------------ side panel */
function SidePanel({ model, sel, onSelect }) {
  const node = sel && model.nodes[sel];
  const total = model.candidates.length;
  const gaps = model.reqs.filter((r) => r.data.held_by === 0);
  const mustGaps = gaps.filter((r) => model.reqEdges[r.id]?.importance === 'must_have');
  const rareReqs = model.reqs.filter((r) => r.data.held_by === 1);
  const central = [...model.skills].sort((a, b) => b.data.held_by - a.data.held_by || Number(b.data.required) - Number(a.data.required))[0];
  const rare = model.skills.filter((s) => s.data.held_by === 1);
  const avgCoverage = model.reqs.length && total ? model.reqs.reduce((s, r) => s + r.data.held_by / total, 0) / model.reqs.length : 0;

  return (
    <div className="stack">
      <Card>
        {!node ? (
          <>
            <div className="eyebrow">Selection</div>
            <p className="muted mt-sm">Click a requirement to see which candidates cover it, or a candidate to see their skills.</p>
          </>
        ) : node.type === 'candidate' ? <CandidatePanel model={model} node={node} /> : (
          <>
            <div className="eyebrow">{node.data.required ? 'Selected requirement' : 'Selected skill'}</div>
            <h2 className="side-panel" style={{ fontSize: 22, margin: '6px 0' }}>{node.label}</h2>
            <p className="muted">
              {node.data.required ? (model.reqEdges[node.id]?.importance === 'must_have' ? 'Must-have' : 'Nice-to-have') : 'Candidate skill'} · {node.data.category}
              <br />covered by {node.data.held_by} of {total} candidate{total === 1 ? '' : 's'}
            </p>
            {model.has.filter((e) => e.target === node.id).map((e) => ({ e, c: model.nodes[e.source] }))
              .sort((a, b) => (b.c.data.score ?? 0) - (a.c.data.score ?? 0)).map(({ e, c }) => (
                <div key={c.id}>
                  <div className="cand-row" style={{ cursor: 'pointer' }} onClick={() => onSelect(c.id)}>{c.label}<span>score {num(c.data.score)}</span></div>
                  {e.data.evidence && <div className="quote small" style={{ padding: '4px 4px 0' }}>“{e.data.evidence}”</div>}
                </div>
              ))}
            {model.related.some((e) => e.source === node.id || e.target === node.id) && (
              <><div className="mini-label mt">Related skills</div>
                <Chips items={model.related.filter((e) => e.source === node.id || e.target === node.id).map((e) => model.nodes[e.source === node.id ? e.target : e.source].label)} /></>
            )}
          </>
        )}
      </Card>

      {total > 0 && (gaps.length > 0 || rareReqs.length > 0) && (
        <div className="gap-alert">
          <h3>Talent gap in this pool</h3>
          {gaps.length > 0 && <p>No candidate covers <b>{gaps.map((g) => g.label).join(', ')}</b>{mustGaps.length ? ` (${mustGaps.length} must-have)` : ''}.</p>}
          {rareReqs.length > 0 && <p className={gaps.length ? 'mt-sm' : ''}>Only 1 of {total} has <b>{rareReqs.map((g) => g.label).join(', ')}</b>.</p>}
        </div>
      )}

      {total > 0 && (
        <Card title="Graph insights">
          <div className="stack-sm">
            {central && <div><b>Most common skill</b><p className="muted">{central.label}: held by {central.data.held_by} of {total} candidates{central.data.required ? ' and required by the role' : ''}</p></div>}
            <div><b>Average requirement coverage</b><p className="muted">{pct(avgCoverage)} of candidates per requirement</p></div>
            {rare.length > 0 && <div><b>Rare skills</b><p className="muted">{rare.slice(0, 6).map((r) => r.label).join(', ')}: 1 candidate each</p></div>}
            <p className="tiny muted">Competency groups and relations come from the skill taxonomy; candidate skills are verified CV evidence.</p>
          </div>
        </Card>
      )}
    </div>
  );
}

function CandidatePanel({ model, node }) {
  const held = new Set(model.has.filter((e) => e.source === node.id).map((e) => e.target));
  const covered = model.reqs.filter((r) => held.has(r.id));
  const missing = model.reqs.filter((r) => !held.has(r.id));
  return (
    <>
      <div className="eyebrow">Selected candidate</div>
      <h2 style={{ fontSize: 22, margin: '6px 0' }}>{node.label}</h2>
      <p className="muted">Score {num(node.data.score)} · must-haves {pct(node.data.must_have_coverage)}{node.data.total_years_experience != null ? ` · ${num(node.data.total_years_experience, 1)} yrs` : ''}</p>
      <div className="mini-label mt">Covers ({covered.length})</div>
      <Chips items={covered.map((r) => r.label)} tone="match" />
      <div className="mini-label mt">Not evidenced ({missing.length})</div>
      <Chips items={missing.map((r) => r.label)} tone="missing" />
      <div className="mt"><Badge tone="indigo">{held.size} skills linked in this view</Badge></div>
    </>
  );
}
