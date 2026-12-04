import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { recruiter } from '../api/recruiterApi.js';
import { files } from '../../files/api/filesApi.js';
import {
  AiProgress, Button, Card, Chips, Empty, ErrorBlock, Field, FileDrop, FilePill, LoadingBlock, Modal, PageHeader, Segmented,
  StatusBadge, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { fmtSize, label, num, relTime, validateFile } from '../../../shared/services/format.js';

export default function PostingsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('all');
  const { data, loading, error, reload } = useAsync(async () => (await recruiter.jobs()).data, []);
  const open = params.get('new') === '1';
  const items = (data || []).filter((j) => filter === 'all' || j.status === filter);

  return (
    <>
      <PageHeader title="Jobs" subtitle="Post roles, review the extracted requirements and track candidates."
        actions={<Button icon="plus" onClick={() => setParams({ new: '1' })}>Post a job</Button>} />
      <div className="mb"><Segmented value={filter} onChange={setFilter} options={[
        { value: 'all', label: `All (${data?.length ?? 0})` },
        { value: 'open', label: `Open (${data?.filter((j) => j.status === 'open').length ?? 0})` },
        { value: 'closed', label: `Closed (${data?.filter((j) => j.status === 'closed').length ?? 0})` }]} /></div>
      {loading ? <Card><LoadingBlock rows={5} /></Card> : error ? <ErrorBlock error={error} onRetry={reload} /> : items.length ? (
        <div className="grid g3">
          {items.map((j) => {
            const must = j.requirements.filter((r) => r.importance === 'must_have');
            return (
              <div key={j.id} className="card job-card" role="button" tabIndex={0} onClick={() => navigate(`/postings/${j.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/postings/${j.id}`)}>
                <div className="between" style={{ alignItems: 'flex-start' }}>
                  <div><h3>{j.title}</h3><div className="small muted">{j.location || 'No location'} · {label(j.employment_type)} · v{j.version}</div></div>
                  <StatusBadge status={j.status} />
                </div>
                <Chips items={must.map((r) => r.name)} tone="missing" max={5} />
                <div className="between small muted">
                  <span>{must.length} must-have · {j.requirements.length - must.length} nice-to-have{j.min_total_years ? ` · ${num(j.min_total_years)}+ yrs` : ''}</span>
                  <span>{relTime(j.created_at)}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : <Card><Empty icon="briefcase" title="No jobs here" action={<Button icon="plus" onClick={() => setParams({ new: '1' })}>Post a job</Button>} /></Card>}
      <CreateJobModal open={open} onClose={() => setParams({})} onCreated={(j) => navigate(`/postings/${j.id}`)} />
    </>
  );
}

function CreateJobModal({ open, onClose, onCreated }) {
  const [source, setSource] = useState('text');
  const [form, setForm] = useState({ title: '', description: '', location: '', employment_type: 'full_time', company: '' });
  const [file, setFile] = useState(null);
  const { busy, run, take } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function create() {
    const job = await run(async () => {
      const base = {
        ...(form.title.trim() ? { title: form.title.trim() } : {}),
        ...(form.company.trim() ? { company: form.company.trim() } : {}),
        ...(form.location.trim() ? { location: form.location.trim() } : {}),
        employment_type: form.employment_type, status: 'open',
      };
      if (source === 'text') {
        if (form.description.trim().length < 30) throw new Error('The job description needs at least 30 characters.');
        return take(await recruiter.createJob({ ...base, description: form.description.trim() }));
      }
      const f = take(await files.upload(validateFile(file), 'jd'));
      return take(await recruiter.createJob({ ...base, jd_file_id: f.id }));
    }, { success: 'Job posted: review the extracted requirements' });
    if (job) onCreated(job);
  }

  return (
    <Modal open={open} title="Post a job" onClose={busy ? () => {} : onClose}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button icon="sparkles" loading={busy} onClick={create}>Extract requirements & post</Button></>}>
      <div className="stack-sm">
        <Segmented value={source} onChange={setSource} options={[{ value: 'text', label: 'Paste description' }, { value: 'file', label: 'Upload document' }]} />
        {source === 'text' ? (
          <Field label="Job description" hint="Include requirements and nice-to-haves: they are extracted automatically.">
            <textarea className="textarea" rows={10} maxLength={15000} value={form.description} onChange={set('description')} />
          </Field>
        ) : file ? <FilePill name={file.name} sub={fmtSize(file.size)} onRemove={() => setFile(null)} /> : <FileDrop onFiles={(fs) => fs[0] && setFile(fs[0])} title="Drop the job description" />}
        <div className="grid g2" style={{ gap: 12 }}>
          <Field label="Title" hint="Optional: taken from the JD if empty"><input className="input" maxLength={120} value={form.title} onChange={set('title')} /></Field>
          <Field label="Company" hint="Defaults to your company"><input className="input" maxLength={120} value={form.company} onChange={set('company')} /></Field>
          <Field label="Location"><input className="input" maxLength={120} value={form.location} onChange={set('location')} /></Field>
          <Field label="Employment type">
            <select className="select" value={form.employment_type} onChange={set('employment_type')}>
              {['full_time', 'part_time', 'contract', 'internship'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </select>
          </Field>
        </div>
        <AiProgress active={busy} title="Extracting requirements…" detail="Must-haves and nice-to-haves are read from the JD and verified against its text" />
      </div>
    </Modal>
  );
}
