import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { STATUS_TONE, label } from '../services/format.js';

/* ------------------------------------------------------------------ icons */
const PATHS = {
  logo: 'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm12 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM7.5 8.5 11 15m5.5-6.5L13 15',
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  columns: 'M4 4h6v16H4zM14 4h6v16h-6z',
  route: 'M4 6h10M4 12h16M4 18h7',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v4l3 2',
  briefcase: 'M4 8h16v11H4zM9 8V5h6v3',
  chart: 'M5 20V10m7 10V4m7 16v-7',
  graph: 'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm12 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM7.5 8.5 11 15m5.5-6.5L13 15',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  download: 'M12 4v12m0 0-4-4m4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.3-4.3',
  check: 'm5 12 5 5 9-10',
  checkCircle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm-4-9 3 3 5-6',
  alert: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5m0 3.5v.5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-10v6m0-9v.5',
  x: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3',
  arrowLeft: 'M19 12H5m6-6-6 6 6 6',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14m6-12v14',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.5L4 8m0-4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16m0 4v-4h-4',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0v16',
};
export function Icon({ name, size = 18, stroke = 1.8, className, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" className={className} style={style} aria-hidden="true">
      <path d={PATHS[name] || PATHS.info} />
    </svg>
  );
}

/* --------------------------------------------------------------- toasts */
const ToastContext = createContext(null);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((kind, text) => {
    const id = Math.random().toString(36).slice(2);
    setItems((xs) => (xs.some((x) => x.text === text) ? xs : [...xs, { id, kind, text }]));
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 5000);
  }, []);
  const api = useRef(null);
  api.current ||= {
    info: (t) => push('info', t), success: (t) => push('success', t), warn: (t) => push('warn', t), error: (t) => push('error', t),
  };
  return (
    <ToastContext.Provider value={api.current}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'checkCircle' : 'info'} />
            <span>{t.text}</span>
            <button onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} aria-label="Dismiss">×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

/* ---------------------------------------------------------------- hooks */
/** Load data on mount / when deps change. `fn` returns plain data. */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      if (alive.current) setState({ loading: false, data, error: null });
      return data;
    } catch (e) {
      if (alive.current) setState({ loading: false, data: null, error: e.message });
      return null;
    }
  }, deps);
  useEffect(() => { load(); }, [load]);
  const setData = (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d }));
  return { ...state, reload: load, setData };
}

/** Mutations: busy flag, error toasts, and envelope handling (degraded / warnings -> toasts). */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const take = useCallback((envelope) => {
    if (envelope?.degraded) toast.warn('AI assistant unavailable for part of this request: showing standard results.');
    (envelope?.warnings || []).forEach((w) => toast.info(w));
    return envelope?.data;
  }, [toast]);
  const run = useCallback(async (fn, { success } = {}) => {
    setBusy(true);
    try {
      const out = await fn();
      if (success) toast.success(success);
      return out;
    } catch (e) {
      toast.error(e.message || 'Something went wrong');
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return { busy, run, take };
}

/* ---------------------------------------------------------- primitives */
export function Button({ variant = 'primary', size, icon, loading, children, className = '', to, ...rest }) {
  const cls = `btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`;
  const inner = <>{loading ? <span className="spin" /> : icon && <Icon name={icon} size={16} />}{children}</>;
  if (to) return <Link className={cls} to={to}>{inner}</Link>;
  return <button className={cls} disabled={loading || rest.disabled} {...rest}>{inner}</button>;
}

export function Card({ title, sub, actions, children, className = '', pad = true, eyebrow }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions || eyebrow) && (
        <div className="card-head">
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="actions">{actions}</div>}
        </div>
      )}
      {pad ? <div className="card-body">{children}</div> : children}
    </section>
  );
}

export function PageHeader({ crumbs, back, title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        {back && <Link className="back" to={back.to}><Icon name="arrowLeft" size={15} />{back.label}</Link>}
        {crumbs && (
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span>/</span>}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
              </React.Fragment>
            ))}
          </div>
        )}
        <h1>{title}</h1>
        {subtitle && <div className="subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="actions no-print">{actions}</div>}
    </div>
  );
}

export function Badge({ tone = 'neutral', children, icon }) {
  return <span className={`badge b-${tone}`}>{icon && <Icon name={icon} size={13} />}{children}</span>;
}
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] || 'neutral'}>{label(status)}</Badge>;
export const ImportanceBadge = ({ importance }) => importance === 'must_have'
  ? <Badge tone="orange">Critical</Badge> : <Badge tone="neutral">Minor</Badge>;

export function Stat({ icon, tone, label: text, value, sub }) {
  return (
    <div className="card stat">
      {icon && <div className={`stat-icon ${tone || ''}`}><Icon name={icon} /></div>}
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{text}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

export function Field({ label: text, hint, children }) {
  return <label className="field">{text}{children}{hint && <span className="hint">{hint}</span>}</label>;
}

export function Segmented({ options, value, onChange, dark }) {
  return (
    <div className={`seg ${dark ? 'dark' : ''}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, children }) {
  return (
    <button type="button" className={`toggle btn btn-secondary ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on}>
      <span className="track" />{children}
    </button>
  );
}

export function FileDrop({ multiple, onFiles, title = 'Drop a file here or click to browse', hint = 'PDF, DOC or DOCX · max 5 MB' }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  return (
    <div className={`drop ${over ? 'over' : ''}`} role="button" tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(Array.from(e.dataTransfer.files)); }}>
      <Icon name="upload" size={22} />
      <strong>{title}</strong>
      <span>{hint}</span>
      <input ref={input} type="file" hidden accept=".pdf,.doc,.docx" multiple={multiple}
        onChange={(e) => { onFiles(Array.from(e.target.files)); e.target.value = ''; }} />
    </div>
  );
}

export function FilePill({ name, sub, onRemove }) {
  const e = (name || '').split('.').pop();
  return (
    <div className="file-pill">
      <div className="file-ico">{e}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
        {sub && <div className="small muted">{sub}</div>}
      </div>
      {onRemove && <button className="icon-btn" style={{ color: 'var(--muted)' }} onClick={onRemove} aria-label="Remove"><Icon name="x" size={16} /></button>}
    </div>
  );
}

export function Banner({ tone = 'info', title, children, icon }) {
  return (
    <div className={`banner ${tone}`}>
      <Icon name={icon || (tone === 'ok' ? 'checkCircle' : tone === 'info' ? 'info' : 'alert')} size={20} />
      <div>{title && <b>{title}</b>}{children}</div>
    </div>
  );
}

export function Empty({ icon = 'sparkles', title, text, action }) {
  return (
    <div className="empty">
      <div className="ico"><Icon name={icon} size={24} /></div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 18, w = '100%', style }) {
  return <div className="skel" style={{ height: h, width: w, ...style }} />;
}
export function LoadingBlock({ rows = 3 }) {
  return <div className="stack-sm">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={i === 0 ? 26 : 16} w={i === 0 ? '40%' : `${90 - i * 12}%`} />)}</div>;
}
export function ErrorBlock({ error, onRetry }) {
  return <Banner tone="error" title="Could not load this data">{error} {onRetry && <Button variant="ghost" size="sm" onClick={onRetry}>Retry</Button>}</Banner>;
}

/** Long-running AI step indicator with elapsed time. */
export function AiProgress({ active, title = 'gemma4:26b is working…', detail = 'Usually 5–30 s. Longer when the shared model server is busy.' }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    setSecs(0);
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
  if (!active) return null;
  return (
    <div className="ai-progress" role="status">
      <div className="pulse"><Icon name="sparkles" size={16} /></div>
      <div><b>{title}</b><div className="small">{detail} · {secs}s</div></div>
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, size }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size || ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" style={{ color: 'var(--muted)' }} onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, text, confirmLabel = 'Delete', onConfirm, onClose, busy }) {
  return (
    <Modal open={open} title={title} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button></>}>
      <p className="muted">{text}</p>
    </Modal>
  );
}

export function Chips({ items = [], tone, max }) {
  const shown = max ? items.slice(0, max) : items;
  return (
    <div className="chips">
      {shown.map((x, i) => <span key={i} className={`chip ${tone || ''}`}>{typeof x === 'string' ? x : x.name}</span>)}
      {max && items.length > max && <span className="chip">+{items.length - max}</span>}
    </div>
  );
}

export function Avatar({ text, size = 34, tone = '#4338ca' }) {
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: tone, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: size * 0.4, flex: 'none' }}>
      {text}
    </div>
  );
}
