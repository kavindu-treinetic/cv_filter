// Small dependency-free SVG charts styled to the Skillmap palette.
import React from 'react';
import { COLORS, num } from '../services/format.js';

/** Circular score (0-100). */
export function ScoreRing({ value = 0, size = 96, stroke = 9, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value || 0));
  const color = v >= 75 ? COLORS.must : v >= 50 ? COLORS.experience : v >= 30 ? COLORS.amber : COLORS.orange;
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }} aria-label={`Score ${num(v)} of 100`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div style={{ fontSize: size * 0.28, fontWeight: 750, lineHeight: 1 }}>{num(v)}</div>
          {label && <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{label}</div>}
        </div>
      </div>
    </div>
  );
}

/** "Must-have (45) ▬▬▬ 30" style row. */
export function Meter({ label, value, max, color = COLORS.must, display }) {
  const w = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="meter">
      <span>{label}</span>
      <div className="bar"><span style={{ width: `${w}%`, background: color }} /></div>
      <span className="val">{display ?? num(value)}</span>
    </div>
  );
}

/** Score composition bar built from the backend's `breakdown`. */
export function BreakdownBar({ breakdown, height = 10, showPenalty = true }) {
  if (!breakdown) return null;
  const parts = [
    { v: breakdown.must_have, c: COLORS.must, t: 'Must-have' },
    { v: breakdown.nice_to_have, c: COLORS.nice, t: 'Nice-to-have' },
    { v: breakdown.experience, c: COLORS.experience, t: 'Experience' },
  ];
  if (showPenalty && breakdown.penalty > 0) parts.push({ v: breakdown.penalty, c: 'repeating-linear-gradient(45deg,#fecaca 0 4px,#fff 4px 8px)', t: 'Lost to must-have rule' });
  return (
    <div style={{ display: 'flex', height, borderRadius: 99, overflow: 'hidden', background: '#eef0f4', minWidth: 140 }}>
      {parts.map((p, i) => p.v > 0 && (
        <span key={i} title={`${p.t}: ${num(p.v, 1)} pts`} style={{ width: `${p.v}%`, background: p.c }} />
      ))}
    </div>
  );
}
export function BreakdownLegend({ penalty }) {
  return (
    <div className="legend">
      <span><i style={{ background: COLORS.must }} />Must-have</span>
      <span><i style={{ background: COLORS.nice }} />Nice-to-have</span>
      <span><i style={{ background: COLORS.experience }} />Experience</span>
      {penalty && <span><i style={{ background: '#fecaca' }} />Must-have penalty</span>}
    </div>
  );
}

/** Horizontal bars: [{label, value, max?, color?, sub?, onClick?}] */
export function BarList({ items, max, color = COLORS.must, format = (v) => num(v), empty = 'No data yet' }) {
  if (!items?.length) return <p className="muted small">{empty}</p>;
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="stack-sm">
      {items.map((it, i) => (
        <div key={i} onClick={it.onClick} style={{ cursor: it.onClick ? 'pointer' : 'default' }}>
          <div className="between small" style={{ marginBottom: 4 }}>
            <span className="strong" style={{ color: 'var(--text)' }}>{it.label}{it.sub && <span className="muted" style={{ fontWeight: 400 }}> · {it.sub}</span>}</span>
            <span className="muted nowrap">{format(it.value)}</span>
          </div>
          <div style={{ height: 8, background: '#eef0f4', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, (it.value / top) * 100)}%`, height: '100%', background: it.color || color, borderRadius: 99 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Donut with legend: [{label, value, color}] */
export function Donut({ items, size = 150, stroke = 22, center, sub }) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="row" style={{ gap: 22, alignItems: 'center', flexWrap: 'nowrap' }}>
      <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
        <svg width={size} height={size}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth={stroke} />
          {total > 0 && items.map((it, i) => {
            const len = (c * it.value) / total;
            const el = (
              <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={it.color} strokeWidth={stroke}
                strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform={`rotate(-90 ${size / 2} ${size / 2})`}>
                <title>{`${it.label}: ${it.value}`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
          <div><div style={{ fontSize: 26, fontWeight: 750 }}>{center ?? total}</div>{sub && <div className="tiny muted">{sub}</div>}</div>
        </div>
      </div>
      <div className="stack-sm" style={{ minWidth: 0 }}>
        {items.map((it, i) => (
          <div key={i} className="row small" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: it.color, flex: 'none' }} />
            <span style={{ color: 'var(--text-2)' }}>{it.label}</span>
            <b style={{ marginLeft: 'auto', paddingLeft: 10 }}>{it.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Vertical columns: [{label, value, color?}] with 0-100 scale by default (HTML, so text never scales). */
export function ColumnChart({ items, max = 100, height = 190, color = COLORS.must, onSelect }) {
  if (!items?.length) return <p className="muted small">No data yet</p>;
  return (
    <div style={{ display: 'flex', gap: 10 }}>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height, fontSize: 11, color: 'var(--faint)', paddingTop: 18 }}>
        {[100, 75, 50, 25, 0].map((g) => <span key={g} style={{ lineHeight: '1px' }}>{Math.round((g / 100) * max)}</span>)}
      </div>
      <div style={{ flex: 1, overflowX: 'auto' }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', height: height + 18, minWidth: items.length * 56,
          backgroundImage: 'linear-gradient(#eef0f4 1px, transparent 1px)', backgroundSize: `100% ${height / 4}px`, backgroundPosition: '0 18px' }}>
          {items.map((it, i) => (
            <div key={i} onClick={() => onSelect?.(it)} title={`${it.label}: ${num(it.value, 1)}`}
              style={{ flex: 1, maxWidth: 72, display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: onSelect ? 'pointer' : 'default' }}>
              <b style={{ fontSize: 12.5, marginBottom: 4 }}>{num(it.value)}</b>
              <div style={{ width: '70%', height: Math.max(3, (it.value / max) * height), background: it.color || color, borderRadius: '6px 6px 2px 2px' }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 14, minWidth: items.length * 56, marginTop: 6 }}>
          {items.map((it, i) => <div key={i} className="tiny muted" style={{ flex: 1, maxWidth: 72, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</div>)}
        </div>
      </div>
    </div>
  );
}

/** Radar: axes [string], series [{label, color, values:[0-1]}] */
export function Radar({ axes, series, size = 320 }) {
  if (axes.length < 3) return <p className="muted small">Needs at least 3 competency areas to draw a radar.</p>;
  const cx = size / 2, cy = size / 2, R = size / 2 - 40;
  const pt = (i, v) => {
    const a = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
    return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v];
  };
  return (
    <div>
      <svg width="100%" viewBox={`-90 -10 ${size + 180} ${size + 20}`} style={{ maxWidth: size + 180 }}>
        {[0.25, 0.5, 0.75, 1].map((ring) => (
          <polygon key={ring} points={axes.map((_, i) => pt(i, ring).join(',')).join(' ')} fill="none" stroke="#e5e7eb" />
        ))}
        {axes.map((a, i) => {
          const [x, y] = pt(i, 1);
          const [lx, ly] = pt(i, 1.2);
          return (
            <g key={a}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke="#e5e7eb" />
              <text x={lx} y={ly} fontSize="13" textAnchor={lx < cx - 5 ? 'end' : lx > cx + 5 ? 'start' : 'middle'} fill="#475569">
                {a.length > 24 ? `${a.slice(0, 23)}…` : a}
              </text>
            </g>
          );
        })}
        {series.map((s) => (
          <polygon key={s.label} points={s.values.map((v, i) => pt(i, Math.max(0.02, v)).join(',')).join(' ')}
            fill={s.color} fillOpacity=".14" stroke={s.color} strokeWidth="2" />
        ))}
      </svg>
      <div className="legend" style={{ justifyContent: 'center' }}>
        {series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}
      </div>
    </div>
  );
}
