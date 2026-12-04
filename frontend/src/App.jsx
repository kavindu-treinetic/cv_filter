import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AppRouter from './routes/AppRouter';
import { auth } from './features/auth/api/authApi.js';
import { setToken } from './shared/services/http.js';
import { SessionContext, TOKEN_KEY } from './shared/services/session.js';
import { ToastProvider } from './shared/components/ui.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken('');
    setUser(null);
  }, []);

  const login = useCallback((session) => {
    sessionStorage.setItem(TOKEN_KEY, session.access_token);
    setToken(session.access_token);
    setUser(session.user);
  }, []);

  useEffect(() => {
    window.addEventListener('session-expired', logout);
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) {
      setToken(token);
      auth.me().then((r) => setUser(r.data)).catch(logout).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
    return () => window.removeEventListener('session-expired', logout);
  }, [logout]);

  const session = useMemo(() => ({ user, login, logout }), [user, login, logout]);
  return (
    <ToastProvider>
      <SessionContext.Provider value={session}>
        {loading ? <div className="loading-screen">Restoring your session…</div> : <AppRouter />}
      </SessionContext.Provider>
    </ToastProvider>
  );
}
