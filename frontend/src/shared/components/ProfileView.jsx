import React, { useMemo, useState } from 'react';
import { BarList } from './charts.jsx';
import { Badge, Icon, StatusBadge } from './ui.jsx';
import { COLORS, groupBy, label, num } from '../services/format.js';

/** Extracted CV profile: every skill carries a verbatim quote from the CV. */
export default function ProfileView({ profile, fileName }) {
  const [open, setOpen] = useState(null);
  const byCategory = useMemo(() => groupBy(profile.skills, 'category'), [profile]);
  const categories = Object.keys(byCategory).sort((a, b) => byCategory[b].length - byCategory[a].length);
  const aiVerified = profile.skills.filter((s) => s.sources.includes('llm')).length;

  return (
    <div className="stack">
      <div className="grid g4">
        <Info label="Skills extracted" value={profile.skills.length} />
        <Info label="Experience" value={profile.total_years_experience != null ? `${num(profile.total_years_experience, 1)} yrs` : 'Not stated'} />
        <Info label="Education" value={profile.highest_education ? label(profile.highest_education.level) : '—'}
          sub={profile.highest_education?.field} />
        <Info label="Status" value={<StatusBadge status={profile.status} />} sub={fileName} />
      </div>

      <div className="grid g-1-2">
        <div>
          <div className="mini-label">Skills by competency</div>
          <BarList items={categories.map((c) => ({ label: c, value: byCategory[c].length }))} color={COLORS.experience} />
          {profile.job_titles.length > 0 && (<><div className="mini-label mt">Roles</div><div className="chips">{profile.job_titles.map((t) => <span className="chip" key={t}>{t}</span>)}</div></>)}
          {profile.certifications.length > 0 && (<><div className="mini-label mt">Certifications</div><div className="stack-sm small">{profile.certifications.map((c) => <div key={c}><Icon name="checkCircle" size={14} style={{ color: 'var(--teal-strong)', verticalAlign: -2 }} /> {c}</div>)}</div></>)}
        </div>
        <div>
          <div className="between">
            <div className="mini-label">Skills with CV evidence</div>
            <span className="tiny muted">{aiVerified} found by AI and verified in the text · click a skill to see the quote</span>
          </div>
          {categories.map((c) => (
            <div key={c} style={{ marginBottom: 14 }}>
              <div className="small strong" style={{ marginBottom: 6 }}>{c}</div>
              <div className="chips">
                {byCategory[c].map((s) => (
                  <button key={s.key} type="button" className={`chip ${s.sources.includes('llm') ? 'ai' : ''}`}
                    style={{ cursor: 'pointer', borderColor: open === s.key ? 'var(--primary)' : undefined }}
                    onClick={() => setOpen(open === s.key ? null : s.key)}>
                    {s.name}{s.years ? ` · ${num(s.years, 1)}y` : ''}
                  </button>
                ))}
              </div>
              {byCategory[c].some((s) => s.key === open) && (() => {
                const s = byCategory[c].find((x) => x.key === open);
                return (
                  <div className="callout indigo mt-sm">
                    <div className="quote" style={{ marginTop: 0 }}>“{s.evidence}”</div>
                    <div className="evidence-ok"><Icon name="check" size={14} />Verbatim from the CV · written as “{s.raw}” · {s.mentions} mention{s.mentions > 1 ? 's' : ''}</div>
                  </div>
                );
              })()}
            </div>
          ))}
          {!profile.skills.length && <p className="muted">No skills detected in this CV.</p>}
        </div>
      </div>
      {profile.status === 'degraded' && (
        <p className="small muted"><Badge tone="amber">Fallback</Badge> The AI was unavailable, so only skills from the built-in skill list were detected.</p>
      )}
    </div>
  );
}

function Info({ label: text, value, sub }) {
  return (
    <div className="callout gray">
      <div className="mini-label">{text}</div>
      <div className="strong" style={{ fontSize: 18 }}>{value}</div>
      {sub && <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>}
    </div>
  );
}
