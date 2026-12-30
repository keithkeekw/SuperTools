import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getAppSettings, updateAppSetting, updateAppSettingsOrder } from '@/api';
import { toolRegistry } from '@/tools/registry';
import type { ToolDefinition } from '@/tools/registry';

export type AppSettingsStatus = 'loading' | 'ready' | 'error';

interface AppSettingsContextValue {
  status: AppSettingsStatus;
  error: string | null;
  enabledCount: number;
  orderedTools: readonly ToolDefinition[];
  isToolEnabled: (toolId: string) => boolean;
  setToolEnabled: (toolId: string, enabled: boolean) => Promise<void>;
  setToolOrder: (ids: string[]) => Promise<void>;
  reload: () => void;
}

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppSettingsStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [order, setOrder] = useState<string[]>(() =>
    toolRegistry.map((tool) => tool.id),
  );
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    getAppSettings().then(
      (response) => {
        if (cancelled) {
          return;
        }

        const next: Record<string, boolean> = {};
        for (const app of response.apps) {
          next[app.id] = app.enabled;
        }
        setOverrides(next);
        const registryIds = toolRegistry.map((tool) => tool.id);
        const serverOrder = response.apps
          .map((app) => app.id)
          .filter((id) => registryIds.includes(id));
        setOrder([
          ...serverOrder,
          ...registryIds.filter((id) => !serverOrder.includes(id)),
        ]);
        setStatus('ready');
      },
      (requestError: unknown) => {
        if (cancelled) {
          return;
        }

        setStatus('error');
        setError(errorMessage(requestError));
      },
    );

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const isToolEnabled = useCallback(
    (toolId: string) => overrides[toolId] ?? true,
    [overrides],
  );

  const setToolEnabled = useCallback(
    async (toolId: string, enabled: boolean) => {
      const previous = overrides[toolId] ?? true;
      setOverrides((current) => ({ ...current, [toolId]: enabled }));

      try {
        await updateAppSetting(toolId, enabled);
      } catch (updateError) {
        setOverrides((current) => ({ ...current, [toolId]: previous }));
        throw updateError;
      }
    },
    [overrides],
  );

  const setToolOrder = useCallback(
    async (ids: string[]) => {
      const previous = order;
      setOrder(ids);
      try {
        await updateAppSettingsOrder(ids);
      } catch (updateError) {
        setOrder(previous);
        throw updateError;
      }
    },
    [order],
  );

  const orderedTools = useMemo(() => {
    const byId = new Map(toolRegistry.map((tool) => [tool.id, tool]));
    const ordered = order
      .map((id) => byId.get(id))
      .filter((tool): tool is ToolDefinition => tool !== undefined);
    for (const tool of toolRegistry) {
      if (!order.includes(tool.id)) {
        ordered.push(tool);
      }
    }
    return ordered;
  }, [order]);

  const enabledCount = useMemo(
    () => orderedTools.filter((tool) => isToolEnabled(tool.id)).length,
    [orderedTools, isToolEnabled],
  );

  const value = useMemo(
    () => ({
      status,
      error,
      enabledCount,
      orderedTools,
      isToolEnabled,
      setToolEnabled,
      setToolOrder,
      reload,
    }),
    [
      status,
      error,
      enabledCount,
      orderedTools,
      isToolEnabled,
      setToolEnabled,
      setToolOrder,
      reload,
    ],
  );

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>;
}

export function useAppSettings(): AppSettingsContextValue {
  const context = useContext(AppSettingsContext);

  if (!context) {
    throw new Error('useAppSettings must be used within an AppSettingsProvider');
  }

  return context;
}
