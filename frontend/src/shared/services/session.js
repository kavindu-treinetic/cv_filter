// Session (current user) shared through React context.
import { createContext, useContext } from 'react';

export const SessionContext = createContext({ user: null, logout: () => {} });
export const useSession = () => useContext(SessionContext);
export const TOKEN_KEY = 'ci-token';
