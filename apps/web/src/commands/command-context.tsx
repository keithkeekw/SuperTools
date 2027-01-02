import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'

export interface ScreenCommand {
  id: string;
  group: string;
  label: string;
  description?: string;
  icon?: PhosphorIcon;
  keywords?: string[];
  trailing?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
}

interface CommandMenuStateValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  openMenu: () => void;
  closeMenu: () => void;
}

interface CommandRegistryValue {
  register: (scope: string, commands: ScreenCommand[]) => void;
  unregister: (scope: string) => void;
  getCommands: () => ScreenCommand[];
  subscribe: (listener: () => void) => () => void;
  getVersion: () => number;
}

const CommandMenuStateContext = createContext<CommandMenuStateValue | null>(
  null,
);
const CommandRegistryContext = createContext<CommandRegistryValue | null>(null);

export function CommandMenuProvider({ children }: { children: ReactNode }) {
  const [open, setOpenState] = useState(false);
  const setOpen = useCallback((value: boolean) => setOpenState(value), []);
  const openMenu = useCallback(() => setOpenState(true), []);
  const closeMenu = useCallback(() => setOpenState(false), []);
  const stateValue = useMemo<CommandMenuStateValue>(
    () => ({ open, setOpen, openMenu, closeMenu }),
    [open, setOpen, openMenu, closeMenu],
  );

  const registrations = useRef(new Map<string, ScreenCommand[]>());
  const listeners = useRef(new Set<() => void>());
  const versionRef = useRef(0);

  const notify = useCallback(() => {
    versionRef.current += 1;
    for (const listener of listeners.current) {
      listener();
    }
  }, []);

  const register = useCallback(
    (scope: string, commands: ScreenCommand[]) => {
      registrations.current.set(scope, commands);
      notify();
    },
    [notify],
  );

  const unregister = useCallback(
    (scope: string) => {
      if (registrations.current.delete(scope)) {
        notify();
      }
    },
    [notify],
  );

  const getCommands = useCallback(
    () => [...registrations.current.values()].flat(),
    [],
  );

  const subscribe = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const getVersion = useCallback(() => versionRef.current, []);

  const registryValue = useMemo<CommandRegistryValue>(
    () => ({ register, unregister, getCommands, subscribe, getVersion }),
    [register, unregister, getCommands, subscribe, getVersion],
  );

  return (
    <CommandMenuStateContext.Provider value={stateValue}>
      <CommandRegistryContext.Provider value={registryValue}>
        {children}
      </CommandRegistryContext.Provider>
    </CommandMenuStateContext.Provider>
  );
}

export function useCommandMenuState(): CommandMenuStateValue {
  const context = useContext(CommandMenuStateContext);
  if (!context) {
    throw new Error(
      'useCommandMenuState must be used within a CommandMenuProvider.',
    );
  }
  return context;
}

export function useCommandRegistry(): CommandRegistryValue {
  const context = useContext(CommandRegistryContext);
  if (!context) {
    throw new Error(
      'useCommandRegistry must be used within a CommandMenuProvider.',
    );
  }
  return context;
}

export function useRegisterScreenCommands(
  scope: string,
  commands: ScreenCommand[],
) {
  const registry = useCommandRegistry();
  useEffect(() => {
    registry.register(scope, commands);
    return () => {
      registry.unregister(scope);
    };
  }, [registry, scope, commands]);
}

export function useRegisteredScreenCommands(): ScreenCommand[] {
  const registry = useCommandRegistry();
  useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion);
  return registry.getCommands();
}
