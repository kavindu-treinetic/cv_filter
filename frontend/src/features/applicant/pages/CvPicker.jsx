import React, { useState } from 'react';
import { files } from '../../files/api/filesApi.js';
import { profiles } from '../../profiles/api/profilesApi.js';
import { AiProgress, Button, Field, FileDrop, FilePill, useAction } from '../../../shared/components/ui.jsx';
import { fmtSize, num, relTime, validateFile } from '../../../shared/services/format.js';

/** Choose an extracted CV profile, or upload a new CV (upload -> AI extraction -> select it). */
export default function CvPicker({ items, value, onChange, onCreated }) {
  const [file, setFile] = useState(null);
  const { busy, run, take } = useAction();

  async function extract() {
    const created = await run(async () => {
      const f = take(await files.upload(validateFile(file), 'cv'));
      return take(await profiles.create(f.id));
    }, { success: 'CV analysed: skills extracted with evidence' });
    if (created) {
      setFile(null);
      onCreated?.(created);
      onChange(created.id);
    }
  }

  return (
    <div className="stack-sm">
      {items.length > 0 && (
        <Field label="Use an analysed CV">
          <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">Select a CV…</option>
            {items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.file_name || p.label} · {p.skill_count} skills{p.total_years_experience != null ? ` · ${num(p.total_years_experience, 1)} yrs` : ''} · {relTime(p.created_at)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="mini-label" style={{ marginTop: 6 }}>{items.length ? 'Or upload a new CV' : 'Upload your CV'}</div>
      {file ? (
        <>
          <FilePill name={file.name} sub={fmtSize(file.size)} onRemove={busy ? undefined : () => setFile(null)} />
          <AiProgress active={busy} title="Reading your CV…" detail="Extracting skills and checking each one against the text" />
          {!busy && <Button icon="sparkles" onClick={extract}>Analyse this CV</Button>}
        </>
      ) : (
        <FileDrop onFiles={(fs) => fs[0] && setFile(fs[0])} />
      )}
    </div>
  );
}
