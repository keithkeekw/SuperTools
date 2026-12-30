import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { UpdateCheckResponse } from '@supertools/shared';
import { checkForUpdates, getHealth } from '@/api';

interface UpdateCheckContextValue {
  check: UpdateCheckResponse | null;
  currentVersion: string | null;
  checking: boolean;
  error: string | null;
  refresh: (force?: boolean) => Promise<UpdateCheckResponse | null>;
}

const UpdateCheckContext = createContext<UpdateCheckContextValue | null>(null);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function UpdateCheckProvider({ children }: { children: ReactNode }) {
  const [check, setCheck] = useState<UpdateCheckResponse | null>(null);
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getHealth().then(
      (health) => {
        if (!cancelled) {
          setCurrentVersion(health.version);
        }
      },
      () => {
        // The update check below also reports the current version when it loads.
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async (force = false) => {
    setChecking(true);
    setError(null);
    try {
      const result = await checkForUpdates(force);
      if (mountedRef.current) {
        setCheck(result);
        setCurrentVersion(result.currentVersion);
      }
      return result;
    } catch (failure) {
      if (mountedRef.current) {
        setError(errorMessage(failure));
      }
      return null;
    } finally {
      if (mountedRef.current) {
        setChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh(false);
    const timer = window.setInterval(() => {
      checkForUpdates(false)
        .then((result) => {
          if (mountedRef.current) {
            setCheck(result);
            setCurrentVersion(result.currentVersion);
            setError(null);
          }
        })
        .catch(() => {
          // Background checks stay quiet; the Updates tab shows errors.
        });
    }, 60 * 60 * 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [refresh]);

  const value = useMemo<UpdateCheckContextValue>(
    () => ({ check, currentVersion, checking, error, refresh }),
    [check, currentVersion, checking, error, refresh],
  );

  return (
    <UpdateCheckContext.Provider value={value}>
      {children}
    </UpdateCheckContext.Provider>
  );
}

export function useUpdateCheck(): UpdateCheckContextValue {
  const context = useContext(UpdateCheckContext);
  if (!context) {
    throw new Error(
      'useUpdateCheck must be used within an UpdateCheckProvider.',
    );
  }
  return context;
}
