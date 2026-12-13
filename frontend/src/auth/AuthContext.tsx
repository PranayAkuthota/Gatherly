import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setUnauthorizedHandler } from '../lib/api';
import type { Role } from '../types/api';

export interface AuthSession {
  readonly token: string;
  readonly expiresAt: string;
  readonly userId: string;
  readonly role: Role;
  readonly email: string;
}

interface AuthContextValue {
  readonly session: AuthSession | null;
  readonly isAuthenticated: boolean;
  readonly isAdmin: boolean;
  readonly authNotice: string | null;
  readonly setSessionFromLogin: (input: {
    readonly token: string;
    readonly expiresAt: string;
    readonly email: string;
  }) => void;
  readonly logout: (notice?: string) => void;
  readonly clearAuthNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function decodeJwtPayload(token: string): { sub: string; role: Role } | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { sub?: unknown; role?: unknown };
    if (typeof decoded.sub !== 'string' || (decoded.role !== 'CUSTOMER' && decoded.role !== 'ADMIN')) {
      return null;
    }
    return { sub: decoded.sub, role: decoded.role };
  } catch {
    return null;
  }
}

/**
 * Holds authentication state strictly in memory (D-12).
 * Never reads from or writes to localStorage or sessionStorage.
 */
export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const logout = useCallback((notice?: string) => {
    setSession(null);
    setAuthNotice(notice ?? null);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const setSessionFromLogin = useCallback(
    (input: { readonly token: string; readonly expiresAt: string; readonly email: string }) => {
      const claims = decodeJwtPayload(input.token);
      if (claims === null) {
        setSession(null);
        setAuthNotice('Received an invalid session token. Please sign in again.');
        return;
      }
      setAuthNotice(null);
      setSession({
        token: input.token,
        expiresAt: input.expiresAt,
        userId: claims.sub,
        role: claims.role,
        email: input.email.trim().toLowerCase(),
      });
    },
    [],
  );

  // Register global 401 handler so expired/invalid tokens clear in-memory session cleanly.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      setAuthNotice('Your session has expired or is no longer valid. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Proactively clear session when expiresAt is reached.
  useEffect(() => {
    if (session === null) return;
    const msUntilExpiry = new Date(session.expiresAt).getTime() - Date.now();
    if (Number.isNaN(msUntilExpiry) || msUntilExpiry <= 0) {
      logout('Your session has expired. Please sign in again.');
      return;
    }
    const timer = window.setTimeout(() => {
      logout('Your session has expired. Please sign in again.');
    }, msUntilExpiry);
    return () => window.clearTimeout(timer);
  }, [session, logout]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated: session !== null,
      isAdmin: session?.role === 'ADMIN',
      authNotice,
      setSessionFromLogin,
      logout,
      clearAuthNotice,
    }),
    [session, authNotice, setSessionFromLogin, logout, clearAuthNotice],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
