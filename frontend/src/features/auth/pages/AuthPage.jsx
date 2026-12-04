import React, { useState } from 'react';
import { auth } from '../api/authApi.js';
import { useSession } from '../../../shared/services/session.js';
import { Banner, Button, Field, Icon } from '../../../shared/components/ui.jsx';

const FEATURES = [
  { icon: 'columns', title: 'Evidence-based gap analysis', text: 'Every skill is quoted from the CV: nothing invented.' },
  { icon: 'route', title: 'Time-bound upskilling roadmaps', text: '4 weeks, 3 months or 6 months, built around your real gaps.' },
  { icon: 'chart', title: 'Blind multi-CV ranking', text: 'Scores computed in code; the AI explains, it does not decide.' },
  { icon: 'graph', title: 'Skill knowledge graph', text: 'See who covers which requirement and where the talent gaps are.' },
];

export default function AuthPage() {
  const { login } = useSession();
  const [mode, setMode] = useState('login');
  const [role, setRole] = useState('applicant');
  const [form, setForm] = useState({ email: '', password: '', full_name: '', company_name: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = mode === 'login'
        ? await auth.login({ email: form.email, password: form.password })
        : await auth.signup({
          email: form.email, password: form.password, full_name: form.full_name, role,
          ...(role === 'recruiter' ? { company_name: form.company_name } : {}),
        });
      login(r.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero">
        <div>
          <div className="brand" style={{ padding: 0 }}><span className="brand-mark"><Icon name="logo" size={20} /></span>Skillmap</div>
          <h1>Find the fit.<br />Close the gap.</h1>
          <p>AI-powered recruitment and career gap analysis, grounded in what the CV actually says.</p>
          {FEATURES.map((f) => (
            <div className="feat" key={f.title}><div className="ico"><Icon name={f.icon} /></div><div><b>{f.title}</b>{f.text}</div></div>
          ))}
        </div>
        <div className="small" style={{ color: 'var(--navy-muted)' }}>Powered by gemma4:26b · runs entirely on your infrastructure</div>
      </section>

      <section className="auth-form">
        <form onSubmit={submit}>
          <div>
            <h1 style={{ fontSize: 28 }}>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
            <p className="muted mt-sm">{mode === 'login' ? 'Sign in to your workspace.' : 'Choose the workspace you need. It takes 30 seconds.'}</p>
          </div>

          {mode === 'signup' && (
            <>
              <div className="role-cards">
                {[['applicant', 'user', 'Applicant', 'Analyse my CV and plan my growth'], ['recruiter', 'users', 'Recruiter', 'Post roles and evaluate candidates']].map(([value, icon, title, text]) => (
                  <button type="button" key={value} className={`role-card ${role === value ? 'on' : ''}`} onClick={() => setRole(value)} aria-pressed={role === value}>
                    <Icon name={icon} /><b>{title}</b><small>{text}</small>
                  </button>
                ))}
              </div>
              <Field label="Full name"><input className="input" required maxLength={100} value={form.full_name} onChange={set('full_name')} autoComplete="name" /></Field>
              {role === 'recruiter' && (
                <Field label="Company"><input className="input" required maxLength={120} value={form.company_name} onChange={set('company_name')} autoComplete="organization" /></Field>
              )}
            </>
          )}

          <Field label="Email"><input className="input" type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
            <input className="input" type="password" required minLength={mode === 'signup' ? 8 : 1} maxLength={72} value={form.password}
              onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </Field>

          {error && <Banner tone="error">{error}</Banner>}
          <Button size="lg" loading={busy} type="submit">{mode === 'login' ? 'Sign in' : `Create ${role} account`}</Button>
          <Button variant="ghost" type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>
            {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </Button>
          {mode === 'login' && (
            <div className="demo">Demo accounts (local seed): <b>applicant@example.com</b> / <b>recruiter@example.com</b>, password <b>Demo@12345</b></div>
          )}
        </form>
      </section>
    </div>
  );
}
