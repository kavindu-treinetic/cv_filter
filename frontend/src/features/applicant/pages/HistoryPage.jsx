import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { applicant } from '../api/applicantApi.js';
import { Badge, Card, Empty, ErrorBlock, LoadingBlock, PageHeader, Segmented, StatusBadge, useAsync } from '../../../shared/components/ui.jsx';
import { fmtDate, num, relTime } from '../../../shared/services/format.js';

export default function HistoryPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('gaps');
  const { data, loading, error, reload } = useAsync(async () => {
    const [g, r, a] = await Promise.all([applicant.gaps(), applicant.roadmaps(), applicant.applications()]);
    return { gaps: g.data, roadmaps: r.data, apps: a.data };
  }, []);

  return (
    <>
      <PageHeader title="History" subtitle="Everything you have analysed, planned and applied for." />
      {loading ? <Card><LoadingBlock /></Card> : error ? <ErrorBlock error={error} onRetry={reload} /> : (
        <>
          <div className="mb"><Segmented value={tab} onChange={setTab} options={[
            { value: 'gaps', label: `Gap analyses (${data.gaps.length})` },
            { value: 'roadmaps', label: `Roadmaps (${data.roadmaps.length})` },
            { value: 'apps', label: `Applications (${data.apps.length})` }]} /></div>
          <Card pad={false}>
            {tab === 'gaps' && (data.gaps.length ? (
              <table className="table">
                <thead><tr><th>Role</th><th>Company</th><th>Score</th><th>Mode</th><th>Date</th></tr></thead>
                <tbody>{data.gaps.map((g) => (
                  <tr key={g.id} className="click" onClick={() => navigate(`/gap/${g.id}`)}>
                    <td className="strong">{g.job.title}</td><td className="muted">{g.job.company || 'Pasted / uploaded JD'}</td>
                    <td><b>{num(g.score)}</b>/100</td><td>{g.degraded ? <Badge tone="amber">Fallback</Badge> : <Badge tone="indigo">AI</Badge>}</td>
                    <td className="muted">{fmtDate(g.created_at)}</td>
                  </tr>))}</tbody>
              </table>) : <Empty icon="columns" title="No analyses yet" />)}
            {tab === 'roadmaps' && (data.roadmaps.length ? (
              <table className="table">
                <thead><tr><th>Plan</th><th>Hours / week</th><th>Mode</th><th>Created</th></tr></thead>
                <tbody>{data.roadmaps.map((r) => (
                  <tr key={r.id} className="click" onClick={() => navigate(`/roadmap/${r.id}`)}>
                    <td className="strong">{r.timeframe_weeks}-week roadmap</td><td>{r.hours_per_week} h</td>
                    <td>{r.degraded ? <Badge tone="amber">Fallback</Badge> : <Badge tone="indigo">AI</Badge>}</td><td className="muted">{relTime(r.created_at)}</td>
                  </tr>))}</tbody>
              </table>) : <Empty icon="route" title="No roadmaps yet" />)}
            {tab === 'apps' && (data.apps.length ? (
              <table className="table">
                <thead><tr><th>Role</th><th>Company</th><th>Location</th><th>Status</th><th>Applied</th></tr></thead>
                <tbody>{data.apps.map((a) => (
                  <tr key={a.id}><td className="strong">{a.job.title}</td><td className="muted">{a.job.company}</td><td className="muted">{a.job.location}</td>
                    <td><StatusBadge status={a.status} /></td><td className="muted">{fmtDate(a.created_at)}</td></tr>))}</tbody>
              </table>) : <Empty icon="briefcase" title="No applications yet" />)}
          </Card>
        </>
      )}
    </>
  );
}
