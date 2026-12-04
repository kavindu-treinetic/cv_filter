// Formatting + small domain helpers shared by all pages.

export const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
export const num = (x, d = 0) => (x == null ? '—' : Number(x).toFixed(d).replace(/\.0+$/, ''));
export const shortId = (id) => (id ? `#${id.slice(-5).toUpperCase()}` : '');

export function relTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 30) return `${Math.round(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtShort = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const fmtSize = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const ext = (name = '') => (name.split('.').pop() || '').toLowerCase();

export const LABELS = {
  full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', internship: 'Internship',
  intern: 'Intern', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead',
  must_have: 'Must-have', nice_to_have: 'Nice-to-have',
  submitted: 'Submitted', shortlisted: 'Shortlisted', rejected: 'Rejected',
  queued: 'Queued', running: 'Running', done: 'Complete', failed: 'Failed',
  open: 'Open', closed: 'Closed', ready: 'Ready', degraded: 'Fallback', processing: 'Processing',
  bachelor: "Bachelor's", master: "Master's", phd: 'PhD', diploma: 'Diploma', none: 'None',
};
export const label = (v) => LABELS[v] || v || '—';

export const STATUS_TONE = {
  submitted: 'indigo', shortlisted: 'green', rejected: 'red', queued: 'neutral', running: 'indigo',
  done: 'green', failed: 'red', open: 'green', closed: 'neutral', ready: 'teal', degraded: 'amber',
};

// Palette used by every chart (matches the design legend)
export const COLORS = {
  must: '#4338ca', nice: '#818cf8', experience: '#0e7490', penalty: '#e5e7eb',
  teal: '#0e7490', orange: '#c2410c', purple: '#7c3aed', amber: '#d97706', green: '#059669', gray: '#94a3b8',
};
export const SERIES = ['#4338ca', '#0e7490', '#d97706', '#7c3aed', '#059669', '#db2777'];
export const CATEGORY_COLORS = [
  ['#eef2ff', '#4338ca'], ['#fef3c7', '#b45309'], ['#e0f2f1', '#0e7490'], ['#fdf1e8', '#c2410c'],
  ['#f3effc', '#6d28d9'], ['#ecfdf5', '#047857'], ['#fdf2f8', '#be185d'], ['#f1f5f9', '#475569'],
];
export function categoryColor(category, categories) {
  const i = Math.max(0, categories.indexOf(category));
  return CATEGORY_COLORS[i % CATEGORY_COLORS.length];
}

export function validateFile(f) {
  if (!f) throw new Error('Choose a document first.');
  if (f.size > 5 * 1024 * 1024) throw new Error(`${f.name} is larger than 5 MB.`);
  if (!/\.(pdf|docx?)$/i.test(f.name)) throw new Error(`${f.name}: use PDF, DOC or DOCX.`);
  return f;
}

export function groupBy(items, key) {
  return items.reduce((acc, it) => {
    const k = typeof key === 'function' ? key(it) : it[key];
    (acc[k] ||= []).push(it);
    return acc;
  }, {});
}

export function download(filename, text, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const addDays = (date, days) => { const d = new Date(date); d.setDate(d.getDate() + days); return d; };
