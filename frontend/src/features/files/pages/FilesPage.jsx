import React, { useState } from 'react';
import { files } from '../api/filesApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import ProfileView from '../../../shared/components/ProfileView.jsx';
import { useSession } from '../../../shared/services/session.js';
import {
  AiProgress, Badge, Button, Card, ConfirmModal, Empty, ErrorBlock, FileDrop, LoadingBlock, Modal, PageHeader, Segmented,
  StatusBadge, useAction, useAsync,
} from '../../../shared/components/ui.jsx';
import { ext, fmtDate, fmtSize, num, relTime, validateFile } from '../../../shared/services/format.js';

export default function FilesPage() {
  const { user } = useSession();
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('cv');
  const [autoExtract, setAutoExtract] = useState(true);
  const [detail, setDetail] = useState(null);
  const [profile, setProfile] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [working, setWorking] = useState('');
  const { busy, run, take } = useAction();

  const { data, loading, error, reload } = useAsync(async () => {
    const [fs, ps] = await Promise.all([files.list(filter || undefined), profiles.list()]);
    return { files: fs.data, profiles: ps.data };
  }, [filter]);
  const profileByFile = Object.fromEntries((data?.profiles || []).map((p) => [p.file_id, p]));

  async function upload(list) {
    await run(async () => {
      list.forEach(validateFile);
      for (const f of list) {
        setWorking(`Uploading ${f.name}…`);
        const stored = take(await files.upload(f, kind));
        if (kind === 'cv' && autoExtract) {
          setWorking(`Extracting skills from ${f.name}…`);
          take(await profiles.create(stored.id));
        }
      }
    }, { success: list.length > 1 ? `${list.length} files uploaded` : 'File uploaded' });
    setWorking('');
    reload();
  }
  async function extract(fileId) {
    setWorking('Extracting skills…');
    const p = await run(async () => take(await profiles.create(fileId)), { success: 'Profile extracted' });
    setWorking('');
    if (p) { setProfile({ profile: p }); reload(); }
  }
  async function openProfile(p) {
    const full = await run(async () => (await profiles.detail(p.id)).data);
    if (full) setProfile({ profile: full, fileName: p.file_name });
  }
  async function openDetail(id) {
    const f = await run(async () => (await files.detail(id)).data);
    if (f) setDetail(f);
  }
  async function downloadFile(f) {
    await run(async () => {
      const blob = await files.download(f.id);
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href: url, download: f.original_name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  async function remove() {
    const ok = await run(async () => take(await files.remove(toDelete.id)), { success: 'File and derived data deleted' });
    setToDelete(null);
    if (ok !== undefined) reload();
  }

  return (
    <>
      <PageHeader title={user.role === 'recruiter' ? 'CVs & documents' : 'My CVs & documents'}
        subtitle="Uploaded files stay on your local server. Skills are extracted with a verbatim quote for each one." />

      <div className="grid g-1-2 mb" style={{ alignItems: 'start' }}>
        <Card title="Upload">
          <div className="stack-sm">
            <Segmented value={kind} onChange={setKind} options={[{ value: 'cv', label: 'CV / résumé' }, { value: 'jd', label: 'Job description' }]} />
            <FileDrop multiple onFiles={upload} title={kind === 'cv' ? 'Drop CVs here' : 'Drop job descriptions here'} />
            {kind === 'cv' && (
              <label className="check"><input type="checkbox" checked={autoExtract} onChange={(e) => setAutoExtract(e.target.checked)} />Extract skills right after upload (uses the AI)</label>
            )}
            <AiProgress active={!!working} title={working} detail="Large files and a busy model server can take a little longer" />
          </div>
        </Card>
        <Card title="Extracted CV profiles" sub={`${data?.profiles.length ?? 0} profiles · click to review skills and evidence`}>
          {loading ? <LoadingBlock /> : data?.profiles.length ? (
            <div className="grid g2" style={{ gap: 12 }}>
              {data.profiles.map((p) => (
                <button key={p.id} className="list-btn" onClick={() => openProfile(p)}>
                  <span style={{ minWidth: 0 }}>
                    <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.file_name || p.label}</b>
                    <span className="small muted">{p.label} · {p.skill_count} skills{p.total_years_experience != null ? ` · ${num(p.total_years_experience, 1)} yrs` : ''}</span>
                  </span>
                  <StatusBadge status={p.status} />
                </button>
              ))}
            </div>
          ) : <Empty icon="file" title="No profiles yet" text="Upload a CV to extract its skills." />}
        </Card>
      </div>

      <Card pad={false} title="Files" actions={<Segmented value={filter} onChange={setFilter} options={[{ value: '', label: 'All' }, { value: 'cv', label: 'CVs' }, { value: 'jd', label: 'Job descriptions' }]} />}>
        <div style={{ height: 14 }} />
        {loading ? <div className="card-body"><LoadingBlock /></div> : error ? <div className="card-body"><ErrorBlock error={error} onRetry={reload} /></div> : data.files.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>File</th><th>Type</th><th>Size</th><th>Uploaded</th><th>Profile</th><th className="right">Actions</th></tr></thead>
              <tbody>{data.files.map((f) => {
                const p = profileByFile[f.id];
                return (
                  <tr key={f.id}>
                    <td><div className="row" style={{ flexWrap: 'nowrap' }}><div className="file-ico" style={{ width: 34, height: 38 }}>{ext(f.original_name)}</div><b>{f.original_name}</b></div></td>
                    <td><Badge tone={f.kind === 'cv' ? 'indigo' : 'teal'}>{f.kind === 'cv' ? 'CV' : 'JD'}</Badge></td>
                    <td className="muted">{fmtSize(f.size_bytes)}</td>
                    <td className="muted">{relTime(f.created_at)}</td>
                    <td>{f.kind !== 'cv' ? <span className="muted">—</span> : p
                      ? <Button variant="ghost" size="sm" onClick={() => openProfile(p)}>{p.skill_count} skills</Button>
                      : <Button variant="secondary" size="sm" icon="sparkles" disabled={busy} onClick={() => extract(f.id)}>Extract</Button>}</td>
                    <td className="right nowrap">
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => openDetail(f.id)}>Details</Button>
                      <Button variant="ghost" size="sm" icon="download" disabled={busy} onClick={() => downloadFile(f)}>Download</Button>
                      <Button variant="ghost" size="sm" icon="trash" disabled={busy} onClick={() => setToDelete(f)} style={{ color: 'var(--red)' }}>Delete</Button>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        ) : <Empty icon="upload" title="No files yet" text="Upload a CV or job description to get started." />}
      </Card>

      <Modal open={!!detail} title="File details" onClose={() => setDetail(null)} size="sm">
        {detail && (
          <dl className="kv">
            <dt>Name</dt><dd>{detail.original_name}</dd>
            <dt>Type</dt><dd>{detail.kind === 'cv' ? 'CV' : 'Job description'}</dd>
            <dt>Format</dt><dd>{detail.mime_type}</dd>
            <dt>Size</dt><dd>{fmtSize(detail.size_bytes)}</dd>
            <dt>Uploaded</dt><dd>{fmtDate(detail.created_at)}</dd>
            <dt>ID</dt><dd className="small muted">{detail.id}</dd>
          </dl>
        )}
      </Modal>
      <Modal open={!!profile} title={profile ? `${profile.profile.label} · skill profile` : ''} onClose={() => setProfile(null)}>
        {profile && <ProfileView profile={profile.profile} fileName={profile.fileName} />}
      </Modal>
      <ConfirmModal open={!!toDelete} title="Delete this file?" busy={busy} onClose={() => setToDelete(null)} onConfirm={remove}
        text={`“${toDelete?.original_name}” and everything derived from it (extracted profile, scores, gap analyses, roadmaps and applications) will be permanently deleted.`} />
    </>
  );
}
