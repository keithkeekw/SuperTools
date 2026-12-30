import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, verifyCredentials } from '@/api';

const SESSION_STORAGE_KEY = 'supertools.auth.signedIn';
const REMEMBERED_USERNAME_STORAGE_KEY = 'supertools.login.rememberedUsername';

type AuthContextValue = {
  isAuthenticated: boolean;
  signIn: (username: string, password: string) => Promise<boolean>;
  signOut: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function readSessionFlag(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(signedIn: boolean): void {
  try {
    if (signedIn) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, '1');
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable when the browser blocks site data.
  }
}

export function getRememberedUsername(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_USERNAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function rememberUsername(username: string): void {
  try {
    window.localStorage.setItem(REMEMBERED_USERNAME_STORAGE_KEY, username);
  } catch {
    // Storage can be unavailable when the browser blocks site data.
  }
}

export function forgetUsername(): void {
  try {
    window.localStorage.removeItem(REMEMBERED_USERNAME_STORAGE_KEY);
  } catch {
    // Storage can be unavailable when the browser blocks site data.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(readSessionFlag);

  const signIn = useCallback(async (username: string, password: string) => {
    try {
      const result = await verifyCredentials(username.trim(), password);
      if (!result.ok) {
        return false;
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return false;
      }
      throw error;
    }

    writeSessionFlag(true);
    setIsAuthenticated(true);
    return true;
  }, []);

  const signOut = useCallback(() => {
    writeSessionFlag(false);
    setIsAuthenticated(false);
  }, []);

  const value = useMemo(
    () => ({ isAuthenticated, signIn, signOut }),
    [isAuthenticated, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
