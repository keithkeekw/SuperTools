import { Suspense, lazy, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { AppSidebar } from '@/components/app-sidebar';
import { CommandMenu, CommandMenuTrigger } from '@/components/command-menu';
import { PageSkeleton } from '@/components/page-skeleton';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  CommandMenuProvider,
  useCommandMenuState,
} from '@/commands/command-context';
import {
  bindingLabel,
  matchesShortcutBinding,
} from '@/commands/platform';
import { AppSettingsProvider, useAppSettings } from '@/settings/AppSettingsContext';
import {
  ShortcutSettingsProvider,
  useShortcutSettings,
} from '@/settings/ShortcutSettingsContext';
import { UpdateCheckProvider } from '@/settings/UpdateCheckContext';
import { LoginPage } from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';
import { toolRegistry } from './tools/registry';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const EmployeeDetailPage = lazy(
  () => import('./tools/ems/EmployeeDetailPage'),
);
const ProjectDetailPage = lazy(
  () => import('./tools/projects/ProjectDetailPage'),
);

const SIDEBAR_COOKIE_NAME = 'sidebar_state';

function initialSidebarOpen(): boolean {
  try {
    const cookie = document.cookie
      .split('; ')
      .find((row) => row.startsWith(`${SIDEBAR_COOKIE_NAME}=`));
    return cookie ? cookie.slice(SIDEBAR_COOKIE_NAME.length + 1) !== 'false' : true;
  } catch {
    return true;
  }
}

function pageTitle(pathname: string, isToolEnabled: (toolId: string) => boolean): string {
  if (pathname === '/') {
    return 'Dashboard';
  }

  if (pathname === '/settings' || pathname.startsWith('/settings/')) {
    return 'Settings';
  }

  const tool = toolRegistry.find(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
  );

  if (tool) {
    return isToolEnabled(tool.id) ? tool.name : 'Page Not Found';
  }

  return 'Page Not Found';
}

function ShortcutHandler({ onToggleDark }: { onToggleDark: () => void }) {
  const { toggleSidebar } = useSidebar();
  const { open, setOpen } = useCommandMenuState();
  const { settings: shortcuts } = useShortcutSettings();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.repeat) {
        return;
      }
      if (matchesShortcutBinding(event, shortcuts.sidebar)) {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (matchesShortcutBinding(event, shortcuts.theme)) {
        event.preventDefault();
        onToggleDark();
        return;
      }
      if (matchesShortcutBinding(event, shortcuts.commandMenu)) {
        event.preventDefault();
        setOpen(!open);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onToggleDark, open, setOpen, shortcuts, toggleSidebar]);

  return null;
}

function Layout() {
  const { signOut } = useAuth();
  const { isToolEnabled } = useAppSettings();
  const { settings: shortcuts } = useShortcutSettings();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [dark, setDark] = useState(false);
  const title = pageTitle(pathname, isToolEnabled);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    document.title = `${title} · SuperTools`;
  }, [title]);

  useEffect(
    () => () => {
      document.title = 'SuperTools';
    },
    [],
  );

  useEffect(
    () => () => {
      document.documentElement.classList.remove('dark');
    },
    [],
  );

  function handleSignOut() {
    signOut();
    navigate('/login', { replace: true });
  }

  function handleToggleDark() {
    setDark((value) => !value);
  }

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={initialSidebarOpen()}>
        <ShortcutHandler onToggleDark={handleToggleDark} />
        <AppSidebar
          onSignOut={handleSignOut}
          dark={dark}
          onToggleDark={handleToggleDark}
        />
        <SidebarInset className="min-w-0 bg-background">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
          >
            Skip to content
          </a>
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
            <SidebarTrigger
              className="-ml-1"
              title={`Toggle Sidebar (${bindingLabel(shortcuts.sidebar)})`}
            />
            <span aria-hidden="true" className="h-4 w-px bg-border" />
            <span className="min-w-0 truncate font-title text-sm font-semibold tracking-tight">
              {title}
            </span>
            <CommandMenuTrigger />
          </header>
          <div
            id="main-content"
            className={cn(
              'mx-auto w-full flex-1 px-4 py-6 md:px-6 md:py-8',
              pathname !== '/tools/chat' && 'max-w-screen-2xl',
            )}
          >
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </SidebarInset>
        <CommandMenu />
      </SidebarProvider>
    </TooltipProvider>
  );
}

function RequireAuth() {
  const { isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AppSettingsProvider>
      <ShortcutSettingsProvider>
        <UpdateCheckProvider>
          <CommandMenuProvider>
            <Outlet />
          </CommandMenuProvider>
        </UpdateCheckProvider>
      </ShortcutSettingsProvider>
    </AppSettingsProvider>
  );
}

function ToolRouteGuard({
  toolId,
  toolName,
  children,
}: {
  toolId: string;
  toolName: string;
  children: ReactNode;
}) {
  const { status, isToolEnabled } = useAppSettings();

  if (status === 'loading') {
    return <PageSkeleton />;
  }

  if (!isToolEnabled(toolId)) {
    return <NotFoundPage disabledAppName={toolName} />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route path="settings" element={<SettingsPage />} />
            {toolRegistry.map((tool) => {
              const ToolComponent = tool.component;
              return (
                <Route
                  key={tool.id}
                  path={tool.path}
                  element={
                    <ToolRouteGuard toolId={tool.id} toolName={tool.name}>
                      <ToolComponent />
                    </ToolRouteGuard>
                  }
                />
              );
            })}
            <Route
              path="/tools/ems/employees/:employeeId"
              element={
                <ToolRouteGuard toolId="ems" toolName="EMS">
                  <EmployeeDetailPage />
                </ToolRouteGuard>
              }
            />
            <Route
              path="/tools/projects/:projectId"
              element={
                <ToolRouteGuard toolId="projects" toolName="Projects">
                  <ProjectDetailPage />
                </ToolRouteGuard>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
