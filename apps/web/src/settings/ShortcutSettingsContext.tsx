import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type {
  ShortcutBindings,
  ShortcutSettings,
  UpdateShortcutSettingsRequest,
} from '@supertools/shared';
import { getShortcutSettings, updateShortcutSettings } from '@/api';

export const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  sidebar: { primary: true, shift: false, alt: false, key: 'b' },
  theme: { primary: true, shift: true, alt: false, key: 'l' },
  commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
};

function defaultShortcutSettings(): ShortcutSettings {
  return {
    sidebar: { ...DEFAULT_SHORTCUT_BINDINGS.sidebar },
    theme: { ...DEFAULT_SHORTCUT_BINDINGS.theme },
    commandMenu: { ...DEFAULT_SHORTCUT_BINDINGS.commandMenu },
    updatedAt: null,
  };
}

type ShortcutSettingsStatus = 'loading' | 'ready' | 'error';

interface ShortcutSettingsContextValue {
  status: ShortcutSettingsStatus;
  settings: ShortcutSettings;
  error: string | null;
  reload: () => void;
  updateShortcuts: (
    input: UpdateShortcutSettingsRequest,
  ) => Promise<ShortcutSettings>;
  resetDefaults: () => Promise<ShortcutSettings>;
}

const ShortcutSettingsContext =
  createContext<ShortcutSettingsContextValue | null>(null);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ShortcutSettingsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<ShortcutSettings>(
    defaultShortcutSettings,
  );
  const [status, setStatus] = useState<ShortcutSettingsStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    getShortcutSettings().then(
      (loaded) => {
        if (!cancelled) {
          setSettings(loaded);
          setStatus('ready');
        }
      },
      (loadError: unknown) => {
        if (!cancelled) {
          setStatus('error');
          setError(errorMessage(loadError));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const updateShortcuts = useCallback(
    async (input: UpdateShortcutSettingsRequest) => {
      const saved = await updateShortcutSettings(input);
      setSettings(saved);
      setStatus('ready');
      setError(null);
      return saved;
    },
    [],
  );

  const resetDefaults = useCallback(async () => {
    const saved = await updateShortcutSettings({
      sidebar: { ...DEFAULT_SHORTCUT_BINDINGS.sidebar },
      theme: { ...DEFAULT_SHORTCUT_BINDINGS.theme },
      commandMenu: { ...DEFAULT_SHORTCUT_BINDINGS.commandMenu },
    });
    setSettings(saved);
    setStatus('ready');
    setError(null);
    return saved;
  }, []);

  const value = useMemo<ShortcutSettingsContextValue>(
    () => ({
      status,
      settings,
      error,
      reload,
      updateShortcuts,
      resetDefaults,
    }),
    [status, settings, error, reload, updateShortcuts, resetDefaults],
  );

  return (
    <ShortcutSettingsContext.Provider value={value}>
      {children}
    </ShortcutSettingsContext.Provider>
  );
}

export function useShortcutSettings(): ShortcutSettingsContextValue {
  const context = useContext(ShortcutSettingsContext);
  if (!context) {
    throw new Error(
      'useShortcutSettings must be used within a ShortcutSettingsProvider.',
    );
  }
  return context;
}
