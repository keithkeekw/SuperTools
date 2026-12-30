import { useEffect, useMemo, useState } from 'react';
import type { Bookmark, Employee } from '@supertools/shared';
import {
  BookmarkIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SearchIcon,
  UsersIcon,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getBookmarks, getEmsEmployees } from '@/api';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import {
  useCommandMenuState,
  useRegisteredScreenCommands,
  type ScreenCommand,
} from '@/commands/command-context';
import { bindingLabel, bindingParts } from '@/commands/platform';
import { useAppSettings } from '@/settings/AppSettingsContext';
import { useShortcutSettings } from '@/settings/ShortcutSettingsContext';
import { sortBookmarks } from '@/tools/bookmarks/bookmark-utils';

const GROUP_ORDER = [
  'Navigate',
  'Dashboard',
  'Favorite Bookmarks',
  'Settings',
  'EMS',
  'Employees',
];

function groupPriority(group: string): number {
  const index = GROUP_ORDER.indexOf(group);
  return index === -1 ? GROUP_ORDER.length : index;
}

export function CommandMenuTrigger() {
  const { openMenu } = useCommandMenuState();
  const { settings: shortcuts } = useShortcutSettings();
  const parts = bindingParts(shortcuts.commandMenu);

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={openMenu}
      aria-label="Open command menu"
      title={`Open command menu (${bindingLabel(shortcuts.commandMenu)})`}
      className="ml-auto h-8 gap-2 px-2 text-xs text-muted-foreground"
    >
      <SearchIcon data-icon="inline-start" />
      <span className="hidden sm:inline">Search</span>
      <KbdGroup className="hidden sm:inline-flex">
        {parts.map((part) => (
          <Kbd key={part}>{part}</Kbd>
        ))}
      </KbdGroup>
    </Button>
  );
}

export function CommandMenu() {
  const { open, setOpen } = useCommandMenuState();
  const { orderedTools, isToolEnabled } = useAppSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname, search } = location;
  const [favoriteBookmarks, setFavoriteBookmarks] = useState<Bookmark[]>([]);
  const [emsEmployees, setEmsEmployees] = useState<Employee[]>([]);
  const [emsLoading, setEmsLoading] = useState(false);
  const screenCommands = useRegisteredScreenCommands();

  const isDashboard = pathname === '/';
  const isEmsRoute =
    pathname === '/tools/ems' || pathname.startsWith('/tools/ems/');

  useEffect(() => {
    if (!open || !isDashboard) {
      setFavoriteBookmarks([]);
      return;
    }
    let cancelled = false;
    getBookmarks().then(
      (bookmarks) => {
        if (!cancelled) {
          setFavoriteBookmarks(
            sortBookmarks(bookmarks.filter((bookmark) => bookmark.favorite)),
          );
        }
      },
      () => {
        if (!cancelled) {
          setFavoriteBookmarks([]);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, isDashboard]);

  useEffect(() => {
    if (!open || !isEmsRoute) {
      setEmsEmployees([]);
      setEmsLoading(false);
      return;
    }
    let cancelled = false;
    setEmsLoading(true);
    getEmsEmployees().then(
      (employees) => {
        if (!cancelled) {
          setEmsEmployees(employees);
          setEmsLoading(false);
        }
      },
      () => {
        if (!cancelled) {
          setEmsEmployees([]);
          setEmsLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, isEmsRoute]);

  const commonCommands = useMemo<ScreenCommand[]>(() => {
    const commands: ScreenCommand[] = [
      {
        id: 'nav-dashboard',
        group: 'Navigate',
        label: 'Dashboard',
        description: 'Open the Dashboard',
        icon: LayoutDashboardIcon,
        keywords: ['home', 'overview'],
        run: () => navigate('/'),
      },
      {
        id: 'nav-settings',
        group: 'Navigate',
        label: 'Settings',
        description: 'Manage account, apps, AI, and backups',
        icon: SettingsIcon,
        keywords: ['preferences', 'account', 'apps', 'ai', 'backup'],
        run: () => navigate('/settings'),
      },
    ];
    for (const tool of orderedTools) {
      if (!isToolEnabled(tool.id)) {
        continue;
      }
      commands.push({
        id: `app-${tool.id}`,
        group: 'Navigate',
        label: tool.name,
        description: tool.description,
        icon: tool.icon,
        keywords: [tool.id, tool.description],
        run: () => navigate(tool.path),
      });
    }
    return commands;
  }, [isToolEnabled, navigate, orderedTools]);

  const favoriteCommands = useMemo<ScreenCommand[]>(
    () =>
      favoriteBookmarks.map((bookmark) => ({
        id: `favorite-${bookmark.id}`,
        group: 'Favorite Bookmarks',
        label: bookmark.title,
        description: `${bookmark.typeName} · ${bookmark.url}`,
        icon: BookmarkIcon,
        keywords: [
          bookmark.url,
          bookmark.typeName,
          bookmark.categoryName,
          ...bookmark.tags,
        ],
        run: () => {
          window.open(bookmark.url, '_blank', 'noopener,noreferrer');
        },
      })),
    [favoriteBookmarks],
  );

  const employeeCommands = useMemo<ScreenCommand[]>(() => {
    if (emsLoading && emsEmployees.length === 0) {
      return [
        {
          id: 'employees-loading',
          group: 'Employees',
          label: 'Loading employees…',
          icon: UsersIcon,
          disabled: true,
          run: () => undefined,
        },
      ];
    }
    return emsEmployees.map((employee) => ({
      id: `employee-${employee.id}`,
      group: 'Employees',
      label: employee.fullLegalName,
      description: [
        employee.employeeId,
        employee.email,
        employee.departmentName,
        employee.teamName,
      ]
        .filter(Boolean)
        .join(' · '),
      icon: UsersIcon,
      keywords: [
        employee.alsoKnownAs ?? '',
        employee.employeeId,
        employee.email,
        employee.departmentName,
        employee.teamName ?? '',
        employee.status,
        employee.archived ? 'archived' : 'active',
      ],
      trailing: employee.archived ? 'Archived' : undefined,
      run: () => {
        navigate(`/tools/ems/employees/${encodeURIComponent(employee.id)}`, {
          state: { fromSearch: search },
        });
      },
    }));
  }, [emsEmployees, emsLoading, navigate, search]);

  const groupedCommands = useMemo(() => {
    const groups = new Map<string, ScreenCommand[]>();
    for (const command of [
      ...commonCommands,
      ...screenCommands,
      ...employeeCommands,
      ...favoriteCommands,
    ]) {
      const list = groups.get(command.group) ?? [];
      list.push(command);
      groups.set(command.group, list);
    }
    return [...groups.entries()].sort(
      ([left], [right]) =>
        groupPriority(left) - groupPriority(right) ||
        left.localeCompare(right),
    );
  }, [
    commonCommands,
    employeeCommands,
    favoriteCommands,
    screenCommands,
  ]);

  function handleSelect(command: ScreenCommand) {
    if (command.disabled) {
      return;
    }
    setOpen(false);
    try {
      void Promise.resolve(command.run()).catch(() => undefined);
    } catch {
      // Commands may fail in ways their own UI already reports.
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        className="gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command Menu</DialogTitle>
          <DialogDescription>
            Search pages, apps, actions, employees, and favorite bookmarks.
          </DialogDescription>
        </DialogHeader>
        <Command loop>
          <CommandInput
            autoFocus
            placeholder="Search pages, apps, actions, employees..."
            aria-label="Search commands"
            title="Search pages, apps, actions, employees, and favorite bookmarks"
          />
          <CommandList className="max-h-[min(60vh,26rem)]">
            <CommandEmpty>No results found.</CommandEmpty>
            {groupedCommands.map(([group, commands]) => (
              <CommandGroup key={group} heading={group}>
                {commands.map((command) => {
                  const Icon = command.icon;
                  return (
                    <CommandItem
                      key={command.id}
                      value={command.id}
                      keywords={[
                        command.label,
                        command.description ?? '',
                        ...(command.keywords ?? []),
                      ]}
                      disabled={command.disabled}
                      onSelect={() => handleSelect(command)}
                      title={command.description ?? command.label}
                      className="items-start py-2"
                    >
                      {Icon ? (
                        <Icon aria-hidden="true" className="mt-0.5" />
                      ) : (
                        <SearchIcon aria-hidden="true" className="mt-0.5" />
                      )}
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate font-medium text-foreground">
                          {command.label}
                        </span>
                        {command.description && (
                          <span className="truncate text-xs text-muted-foreground">
                            {command.description}
                          </span>
                        )}
                      </div>
                      {command.trailing && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {command.trailing}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>↵</Kbd>
              Select
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>Esc</Kbd>
              Close
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
