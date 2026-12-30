import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BoxesIcon,
  ChevronUpIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  LogOutIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { bindingLabel } from '@/commands/platform';
import { useAppSettings } from '@/settings/AppSettingsContext';
import { useShortcutSettings } from '@/settings/ShortcutSettingsContext';
import { useUpdateCheck } from '@/settings/UpdateCheckContext';

const navItemClass = [
  'relative h-10 rounded-xl px-3 text-sm font-medium text-sidebar-foreground/55 transition-colors',
  'hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
  'data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-foreground',
  'data-active:hover:bg-sidebar-accent data-active:hover:text-sidebar-foreground',
  'after:absolute after:top-1 after:right-1 after:hidden after:size-2 after:rounded-full after:bg-sidebar-primary after:ring-2 after:ring-sidebar',
  'group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:p-0!',
  'group-data-[collapsible=icon]:[&>span.nav-label]:hidden',
  'group-data-[collapsible=icon]:data-active:after:block',
].join(' ');

function isPathActive(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function AppsEmptyRow({ label }: { label: string }) {
  return (
    <div className="ml-4 border-l border-sidebar-border/70 pl-3 group-data-[collapsible=icon]:hidden">
      <div className="flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-sm text-sidebar-foreground/55">
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full border border-sidebar-foreground/25"
        />
        <span className="truncate">{label}</span>
      </div>
    </div>
  );
}

const footerIconButtonClass = [
  'size-8! justify-center gap-0 rounded-xl p-0! text-sidebar-foreground/55',
  'hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
  'data-active:bg-transparent',
].join(' ');

export function AppSidebar({
  onSignOut,
  dark,
  onToggleDark,
}: {
  onSignOut: () => void;
  dark: boolean;
  onToggleDark: () => void;
}) {
  const { pathname } = useLocation();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { status: appsStatus, isToolEnabled, orderedTools } = useAppSettings();
  const { settings: shortcuts } = useShortcutSettings();
  const {
    check: updateCheck,
    currentVersion: appVersion,
  } = useUpdateCheck();
  const updateAvailable = Boolean(
    updateCheck?.updateAvailable && updateCheck.release,
  );
  const releaseTag = updateCheck?.release?.tag ?? null;
  const versionLabel = releaseTag ?? (appVersion ? `v${appVersion}` : '…');
  const [appsOpen, setAppsOpen] = useState(true);

  const showApps = appsOpen || (!isMobile && state === 'collapsed');
  const visibleTools = orderedTools.filter((tool) => isToolEnabled(tool.id));
  const themeShortcut = bindingLabel(shortcuts.theme);
  const themeLabel = dark ? 'Switch to Light Mode' : 'Switch to Dark Mode';

  function handleNavigate() {
    if (isMobile) {
      setOpenMobile(false);
    }
  }

  return (
    <Sidebar variant="floating" collapsible="icon">
      <SidebarHeader className="px-3 pt-4 pb-2 group-data-[collapsible=icon]:px-2">
        <Link
          to="/"
          aria-label="SuperTools Dashboard"
          title="Go to Dashboard"
          onClick={handleNavigate}
          className="flex items-center gap-3 rounded-2xl outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center"
        >
          <BoxesIcon
            aria-hidden="true"
            className="size-8 shrink-0 text-sidebar-primary group-data-[collapsible=icon]:size-7"
            strokeWidth={2.1}
          />
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <div className="truncate font-title text-[19px] leading-none font-bold tracking-tight">
              SuperTools
            </div>
            <div className="mt-1.5 truncate text-[11px] leading-none font-medium text-sidebar-foreground/55">
              Every Tool. One Workspace.
            </div>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent className="py-2">
        <SidebarGroup className="px-3 py-1.5 group-data-[collapsible=icon]:px-2">
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip="Dashboard"
                  isActive={pathname === '/'}
                  render={<NavLink to="/" end />}
                  onClick={handleNavigate}
                  className={navItemClass}
                >
                  <LayoutDashboardIcon />
                  <span className="nav-label truncate">Dashboard</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip="Settings"
                  isActive={isPathActive(pathname, '/settings')}
                  render={<NavLink to="/settings" />}
                  onClick={handleNavigate}
                  className={navItemClass}
                >
                  <SettingsIcon />
                  <span className="nav-label truncate">Settings</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator className="mx-0 my-1.5 w-full bg-sidebar-border/70" />

        <SidebarGroup className="px-3 py-1.5 group-data-[collapsible=icon]:px-2">
          <SidebarGroupLabel
            render={
              <button
                type="button"
                aria-expanded={appsOpen}
                aria-label={appsOpen ? 'Hide Apps list' : 'Show Apps list'}
                title={appsOpen ? 'Hide Apps list' : 'Show Apps list'}
                onClick={() => setAppsOpen((open) => !open)}
              />
            }
            className="h-9 w-full gap-2.5 rounded-xl px-2.5 text-sm font-semibold text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          >
            <ListTodoIcon className="text-sidebar-foreground/65" />
            <span>Apps</span>
            <ChevronUpIcon
              className={`ml-auto shrink-0 transition-transform ${appsOpen ? '' : 'rotate-180'}`}
            />
          </SidebarGroupLabel>

          {showApps ? (
            <SidebarGroupContent>
              {orderedTools.length === 0 ? (
                <AppsEmptyRow label="No Apps Yet" />
              ) : appsStatus === 'loading' ? (
                <div
                  role="status"
                  className="ml-4 flex flex-col gap-1 border-l border-sidebar-border/70 pl-3 group-data-[collapsible=icon]:hidden"
                >
                  <span className="sr-only">Loading Apps…</span>
                  <Skeleton className="h-9 w-full rounded-xl" />
                  <Skeleton className="h-9 w-full rounded-xl" />
                </div>
              ) : visibleTools.length === 0 ? (
                <AppsEmptyRow label="No Apps Enabled" />
              ) : (
                <div className="ml-4 border-l border-sidebar-border/70 pl-3 group-data-[collapsible=icon]:ml-0 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:pl-0">
                  <SidebarMenu className="gap-1">
                    {visibleTools.map((tool) => {
                      const ToolIcon = tool.icon;
                      return (
                        <SidebarMenuItem key={tool.id}>
                          <SidebarMenuButton
                            tooltip={tool.name}
                            isActive={isPathActive(pathname, tool.path)}
                            render={<NavLink to={tool.path} />}
                            onClick={handleNavigate}
                            className={navItemClass}
                          >
                            <ToolIcon aria-hidden="true" />
                            <span className="nav-label truncate">{tool.name}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </div>
              )}
            </SidebarGroupContent>
          ) : null}
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/70 p-2">
        <SidebarMenu className="flex-row items-center justify-end gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:justify-center">
          <SidebarMenuItem className="mr-auto min-w-0 group-data-[collapsible=icon]:hidden">
            <span
              className="flex items-center gap-1.5 px-2 text-[11px] leading-none font-medium text-sidebar-foreground/50"
              title={
                releaseTag
                  ? `Latest GitHub release tag: ${releaseTag}${
                      appVersion ? ` · Installed version ${appVersion}` : ''
                    }`
                  : appVersion
                    ? `SuperTools v${appVersion} · GitHub release tag loading`
                    : 'Loading SuperTools version'
              }
            >
              <span className="tabular-nums">{versionLabel}</span>
              {updateAvailable && updateCheck?.release && (
                <Link
                  to="/settings?tab=updates"
                  onClick={handleNavigate}
                  title={`Update v${updateCheck.release.version} available`}
                  aria-label={`Update to v${updateCheck.release.version} available`}
                  className="inline-flex items-center gap-1 rounded-full bg-sidebar-primary/15 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-sidebar-primary transition-colors hover:bg-sidebar-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-sidebar-primary"
                  />
                  Update
                </Link>
              )}
            </span>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={`${themeLabel} (${themeShortcut})`}
              aria-label={themeLabel}
              title={`${themeLabel} (${themeShortcut})`}
              aria-pressed={dark}
              className={footerIconButtonClass}
              onClick={onToggleDark}
            >
              {dark ? <SunIcon /> : <MoonIcon />}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Sign Out"
              aria-label="Sign Out"
              title="Sign Out"
              className={footerIconButtonClass}
              onClick={onSignOut}
            >
              <LogOutIcon />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
