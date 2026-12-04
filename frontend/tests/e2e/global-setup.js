// Fail fast with a clear message when the backend is not ready.
const API = process.env.API_URL || 'http://localhost:8000';

export default async function globalSetup() {
  let health;
  try {
    health = await (await fetch(`${API}/api/health`)).json();
  } catch {
    throw new Error(`Backend not reachable at ${API}. Start it first (see backend/README.md).`);
  }
  if (health?.data?.mongo !== 'ok') throw new Error('Backend is up but MongoDB is down.');
  const login = await fetch(`${API}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'recruiter@example.com', password: 'Demo@12345' }),
  });
  if (!login.ok) throw new Error('Demo data missing: run `python -m app.scripts.seed` in backend/.');
  if (health.data.llm !== 'ok') console.warn(`LLM is "${health.data.llm}": AI steps will use the fallback path (tests still pass).`);
}
