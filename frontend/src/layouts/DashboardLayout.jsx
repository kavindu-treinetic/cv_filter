import React, { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { health } from '../shared/services/health.js';
import { useSession } from '../shared/services/session.js';
import { Avatar, Banner, Icon } from '../shared/components/ui.jsx';

const NAV = {
  applicant: [
    { section: 'Workspace', items: [
      { to: '/', icon: 'home', label: 'Dashboard', end: true },
      { to: '/gap', icon: 'columns', label: 'Gap analysis' },
      { to: '/roadmap', icon: 'route', label: 'Upskilling roadmap' },
      { to: '/recommendations', icon: 'target', label: 'Job matches' },
    ] },
    { section: 'Explore', items: [
      { to: '/jobs', icon: 'briefcase', label: 'Job board' },
      { to: '/documents', icon: 'file', label: 'My CVs & documents' },
      { to: '/history', icon: 'clock', label: 'History' },
    ] },
  ],
  recruiter: [
    { section: 'Hiring', items: [
      { to: '/', icon: 'home', label: 'Dashboard', end: true },
      { to: '/postings', icon: 'briefcase', label: 'Jobs' },
      { to: '/evaluate', icon: 'chart', label: 'Candidate evaluation' },
      { to: '/graph', icon: 'graph', label: 'Skill graph' },
    ] },
    { section: 'Library', items: [
      { to: '/documents', icon: 'file', label: 'CVs & documents' },
      { to: '/jobs', icon: 'layers', label: 'Public job board' },
    ] },
  ],
};

/** Invisible while everything works; warns only when the server, database or AI model is down. */
function ServiceNotice() {
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let alive = true;
    const check = () => health()
      .then((r) => {
        if (!alive) return;
        if (r.data.mongo === 'down') setProblem('The database is unavailable, so data cannot be loaded or saved.');
        else if (r.data.llm === 'down') setProblem('The AI model is offline. Features still work and show standard results.');
        else setProblem('');
      })
      .catch(() => alive && setProblem('The server cannot be reached.'));
    check();
    const t = setInterval(check, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return problem ? <div className="mb no-print"><Banner tone="warn">{problem}</Banner></div> : null;
}

export default function DashboardLayout() {
  const { user, logout } = useSession();
  const initials = user.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><Icon name="logo" size={20} /></span>Skillmap</div>
        <div className="role-pill" aria-label="Workspace">
          <span className={user.role === 'applicant' ? 'on' : ''}>Applicant</span>
          <span className={user.role === 'recruiter' ? 'on' : ''}>Recruiter</span>
        </div>
        {NAV[user.role].map((group) => (
          <React.Fragment key={group.section}>
            <div className="nav-section">{group.section}</div>
            <nav className="nav">
              {group.items.map((it) => (
                <NavLink key={it.to} to={it.to} end={it.end}><Icon name={it.icon} size={19} />{it.label}</NavLink>
              ))}
            </nav>
          </React.Fragment>
        ))}
        <div className="sidebar-foot">
          <div className="account">
            <Avatar text={initials} size={34} />
            <div className="who"><strong>{user.full_name}</strong><small>{user.company_name || user.email}</small></div>
            <button className="icon-btn" onClick={logout} title="Sign out" aria-label="Sign out"><Icon name="logout" /></button>
          </div>
        </div>
      </aside>
      <main className="main"><ServiceNotice /><Outlet /></main>
    </div>
  );
}
