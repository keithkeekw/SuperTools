import { useEffect, useMemo, useState } from 'react';
import type { Employee } from '@supertools/shared';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getEmsNotesForEmployees } from '@/api';
import {
  ArchiveIcon,
  Building2Icon,
  CircleAlertIcon,
  CircleCheckIcon,
  DownloadIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
  UsersIcon,
  XIcon,
} from 'lucide-react';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useRegisterScreenCommands } from '@/commands/command-context';
import { BulkAddDialog } from './BulkAddDialog';
import { EmployeeDeleteDialog } from './EmployeeDeleteDialog';
import { EmployeeDialog, toEmployeeRequest } from './EmployeeDialog';
import type { EmployeeFormValues } from './EmployeeDialog';
import { EmployeeTable } from './EmployeeTable';
import { ExportDialog } from './ExportDialog';
import { downloadEmployeesExport, type EmployeeExportFormat } from './ems-export';
import { ManageListsDialog } from './ManageListsDialog';
import {
  STATUS_OPTIONS,
  errorMessage,
  filterAndSortEmployees,
  hasActiveEmployeeFilters,
  teamFilterOptions,
  type EmployeeSort,
  type EmployeeSortKey,
  type EmployeeStatusFilter,
  type EmployeeTab,
  type SortDirection,
} from './ems-utils';
import { useEms } from './useEms';

const STATUS_FILTER_OPTIONS: { value: EmployeeStatusFilter; label: string }[] = [
  { value: 'all', label: 'All Statuses' },
  ...STATUS_OPTIONS,
];

const SORT_KEYS: EmployeeSortKey[] = [
  'fullLegalName',
  'employeeId',
  'email',
  'departmentName',
  'teamName',
  'birthDate',
  'dateJoined',
  'status',
];

function isStatusFilter(value: unknown): value is EmployeeStatusFilter {
  return (
    value === 'all' ||
    value === 'hired' ||
    value === 'probation' ||
    value === 'pip' ||
    value === 'terminated'
  );
}

function isSortKey(value: unknown): value is EmployeeSortKey {
  return typeof value === 'string' && SORT_KEYS.includes(value as EmployeeSortKey);
}

export default function EmsTool() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    employees,
    departments,
    noteTypes,
    status,
    error,
    reload,
    createEmployee,
    editEmployee,
    archiveEmployee,
    restoreEmployee,
    removeEmployee,
    bulkImport,
    addDepartment,
    renameDepartment,
    removeDepartment,
    addTeam,
    renameTeam,
    removeTeam,
    addNoteType,
    renameNoteType,
    removeNoteType,
  } = useEms();

  const tab: EmployeeTab =
    searchParams.get('tab') === 'archived' ? 'archived' : 'active';
  const search = searchParams.get('q') ?? '';
  const rawStatus = searchParams.get('status');
  const statusFilter: EmployeeStatusFilter = isStatusFilter(rawStatus)
    ? rawStatus
    : 'all';
  const departmentFilter = searchParams.get('dept') ?? 'all';
  const teamFilter = searchParams.get('team') ?? 'all';
  const rawSort = searchParams.get('sort');
  const sort: EmployeeSort = {
    key: isSortKey(rawSort) ? rawSort : 'fullLegalName',
    direction: searchParams.get('dir') === 'desc' ? 'desc' : 'asc',
  };

  function updateParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value.length === 0) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    setSearchParams(next, { replace: true });
  }

  function setTab(value: EmployeeTab) {
    updateParams({ tab: value === 'archived' ? 'archived' : null });
  }

  function setSearch(value: string) {
    updateParams({ q: value.length > 0 ? value : null });
  }

  function setStatusFilter(value: EmployeeStatusFilter) {
    updateParams({ status: value === 'all' ? null : value });
  }

  function setDepartmentFilter(value: string) {
    updateParams({
      dept: value === 'all' ? null : value,
      team: null,
    });
  }

  function setTeamFilter(value: string) {
    updateParams({ team: value === 'all' ? null : value });
  }

  useEffect(() => {
    try {
      window.sessionStorage.setItem('ems:lastListSearch', location.search);
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }
  }, [location.search]);

  const [employeeDialog, setEmployeeDialog] = useState<{
    open: boolean;
    employee: Employee | null;
  }>({ open: false, employee: null });
  const [manageOpen, setManageOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const activeCount = useMemo(
    () => employees.filter((employee) => !employee.archived).length,
    [employees],
  );
  const archivedCount = useMemo(
    () => employees.filter((employee) => employee.archived).length,
    [employees],
  );
  const tabTotal = tab === 'active' ? activeCount : archivedCount;

  const departmentOptions = useMemo(
    () => [
      { value: 'all', label: 'All Departments' },
      ...departments.map((department) => ({
        value: department.id,
        label: department.name,
      })),
    ],
    [departments],
  );

  const teamOptions = useMemo(
    () => teamFilterOptions(departments, departmentFilter),
    [departments, departmentFilter],
  );
  const teamSelectOptions = useMemo(
    () => [
      { value: 'all', label: 'All Teams' },
      ...teamOptions.map((team) => ({ value: team.id, label: team.label })),
    ],
    [teamOptions],
  );

  useEffect(() => {
    if (
      departmentFilter !== 'all' &&
      !departments.some((department) => department.id === departmentFilter)
    ) {
      updateParams({ dept: null, team: null });
      return;
    }
    if (
      teamFilter !== 'all' &&
      !teamOptions.some((team) => team.id === teamFilter)
    ) {
      updateParams({ team: null });
    }
  }, [departments, departmentFilter, teamFilter, teamOptions]);

  const visibleEmployees = useMemo(
    () =>
      filterAndSortEmployees(employees, {
        tab,
        search,
        status: statusFilter,
        departmentId: departmentFilter,
        teamId: teamFilter,
        sort,
      }),
    [
      employees,
      tab,
      search,
      statusFilter,
      departmentFilter,
      teamFilter,
      sort,
    ],
  );

  const filtersActive = hasActiveEmployeeFilters(
    search,
    statusFilter,
    departmentFilter,
    teamFilter,
  );

  const countLabel = filtersActive
    ? `${visibleEmployees.length} of ${tabTotal} ${tab === 'archived' ? 'archived ' : ''}${
        tabTotal === 1 ? 'employee' : 'employees'
      }`
    : `${tabTotal} ${tab === 'archived' ? 'archived ' : ''}${
        tabTotal === 1 ? 'employee' : 'employees'
      }`;

  function clearFilters() {
    updateParams({ q: null, status: null, dept: null, team: null });
  }

  function handleSort(column: EmployeeSortKey) {
    const nextDirection: SortDirection =
      sort.key === column
        ? sort.direction === 'asc'
          ? 'desc'
          : 'asc'
        : 'asc';
    updateParams({
      sort: column === 'fullLegalName' ? null : column,
      dir: nextDirection === 'desc' ? 'desc' : null,
    });
  }

  function handleOpenEmployee(employee: Employee) {
    navigate(`/tools/ems/employees/${encodeURIComponent(employee.id)}`, {
      state: { fromSearch: location.search },
    });
  }

  function openAddEmployee() {
    setEmployeeDialog({ open: true, employee: null });
  }

  function openEditEmployee(employee: Employee) {
    setEmployeeDialog({ open: true, employee });
  }

  async function handleEmployeeSubmit(
    values: EmployeeFormValues,
    employee: Employee | null,
  ) {
    const request = toEmployeeRequest(values);
    if (employee) {
      await editEmployee(employee.id, request);
    } else {
      await createEmployee(request);
    }
  }

  async function handleArchive(employee: Employee) {
    setActionError(null);
    setSuccessMessage(null);
    try {
      await archiveEmployee(employee.id);
    } catch (archiveError) {
      setActionError(errorMessage(archiveError));
    }
  }

  async function handleRestore(employee: Employee) {
    setActionError(null);
    setSuccessMessage(null);
    try {
      await restoreEmployee(employee.id);
    } catch (restoreError) {
      setActionError(errorMessage(restoreError));
    }
  }

  function handleBulkImported(count: number) {
    setActionError(null);
    setSuccessMessage(
      `Imported ${count} ${count === 1 ? 'employee' : 'employees'}.`,
    );
  }

  async function handleExport(format: EmployeeExportFormat): Promise<boolean> {
    setActionError(null);
    try {
      const notes = await getEmsNotesForEmployees(
        visibleEmployees.map((employee) => employee.id),
      );
      downloadEmployeesExport(visibleEmployees, format, notes);
      return true;
    } catch (exportError) {
      setActionError(errorMessage(exportError));
      return false;
    }
  }

  useRegisterScreenCommands('ems-list', [
    {
      id: 'ems-add-employee',
      group: 'EMS',
      label: 'Add Employee',
      description: 'Create a new employee record',
      icon: PlusIcon,
      keywords: ['new', 'create', 'staff'],
      disabled: status === 'loading',
      run: openAddEmployee,
    },
    {
      id: 'ems-bulk-add',
      group: 'EMS',
      label: 'Bulk Add',
      description: 'Import employees from a CSV file',
      icon: UploadIcon,
      keywords: ['csv', 'import', 'upload'],
      disabled: status === 'loading',
      run: () => setBulkOpen(true),
    },
    {
      id: 'ems-manage-lists',
      group: 'EMS',
      label: 'Manage Lists',
      description: 'Manage departments, teams, and note types',
      icon: Building2Icon,
      keywords: ['departments', 'teams', 'note types', 'categories'],
      disabled: status === 'loading',
      run: () => setManageOpen(true),
    },
    {
      id: 'ems-export-csv',
      group: 'EMS',
      label: 'Export CSV',
      description: 'Download the current filtered employee list as CSV',
      icon: DownloadIcon,
      keywords: ['download', 'csv', 'export'],
      disabled: status !== 'ready' || visibleEmployees.length === 0,
      run: async () => {
        await handleExport('csv');
      },
    },
    {
      id: 'ems-export-xlsx',
      group: 'EMS',
      label: 'Export XLSX',
      description: 'Download the current filtered employee list as XLSX',
      icon: DownloadIcon,
      keywords: ['download', 'excel', 'xlsx', 'export'],
      disabled: status !== 'ready' || visibleEmployees.length === 0,
      run: async () => {
        await handleExport('xlsx');
      },
    },
    {
      id: 'ems-tab-active',
      group: 'EMS',
      label: 'Active Employees',
      description: `Show active employees (${activeCount})`,
      icon: UsersIcon,
      keywords: ['tab', 'hired', 'probation', 'pip', 'current'],
      run: () => setTab('active'),
    },
    {
      id: 'ems-tab-archived',
      group: 'EMS',
      label: 'Archived Employees',
      description: `Show archived employees (${archivedCount})`,
      icon: ArchiveIcon,
      keywords: ['tab', 'terminated', 'archived'],
      run: () => setTab('archived'),
    },
    {
      id: 'ems-clear-filters',
      group: 'EMS',
      label: 'Clear Filters',
      description: 'Clear search, status, department, and team filters',
      icon: XIcon,
      keywords: ['reset', 'search', 'filters'],
      disabled: !filtersActive,
      run: clearFilters,
    },
  ]);

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            EMS
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Employee Management System.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setManageOpen(true)}
            disabled={status === 'loading'}
            title="Manage departments, teams, and note types"
          >
            <Building2Icon data-icon="inline-start" />
            Manage Lists
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setBulkOpen(true)}
            disabled={status === 'loading'}
            title="Import multiple employees from a CSV file"
          >
            <UploadIcon data-icon="inline-start" />
            Bulk Add
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setExportOpen(true)}
            disabled={status === 'loading' || visibleEmployees.length === 0}
            title={
              visibleEmployees.length === 0
                ? 'No employees match the current filters'
                : 'Export filtered employees'
            }
          >
            <DownloadIcon data-icon="inline-start" />
            Export
          </Button>
          <Button
            type="button"
            onClick={openAddEmployee}
            disabled={status === 'loading'}
            title="Create a new employee record"
          >
            <PlusIcon data-icon="inline-start" />
            Add Employee
          </Button>
        </div>
      </header>

      {status === 'loading' ? (
        <div role="status" className="flex flex-col gap-4">
          <span className="sr-only">Loading Employees…</span>
          <Skeleton className="h-9 w-56" />
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap gap-2.5">
              <Skeleton className="h-9 min-w-52 flex-1" />
              <Skeleton className="h-9 w-40" />
              <Skeleton className="h-9 w-44" />
              <Skeleton className="h-9 w-44" />
            </div>
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <Skeleton className="h-4 w-40 flex-1" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Employees</AlertTitle>
          <AlertDescription>
            {error ?? 'Unable to load employees.'}
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          {successMessage && (
            <Alert className="mb-4">
              <CircleCheckIcon />
              <AlertTitle>Employees Imported</AlertTitle>
              <AlertDescription>{successMessage}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSuccessMessage(null)}
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          {actionError && (
            <Alert variant="destructive" className="mb-4">
              <CircleAlertIcon />
              <AlertTitle>Unable to Update Employee</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActionError(null)}
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          <Tabs
            value={tab}
            onValueChange={(value) => {
              if (value === 'active' || value === 'archived') {
                setTab(value);
              }
            }}
            className="mb-5"
          >
            <TabsList className="h-9 w-full max-w-xs p-1">
              <TabsTrigger
                value="active"
                className="gap-1.5 px-4"
                title="Show active employees"
              >
                Active
                <Badge variant="secondary">{activeCount}</Badge>
              </TabsTrigger>
              <TabsTrigger
                value="archived"
                className="gap-1.5 px-4"
                title="Show archived employees"
              >
                Archived
                <Badge variant="secondary">{archivedCount}</Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-52 flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search employees"
                  aria-label="Search Employees"
                  title="Search employees by name, AKA, employee ID, or email"
                  className="h-9 pr-8 pl-8"
                />
                {search.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear Search"
                    title="Clear Search"
                    className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <XIcon aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </div>

              <Select
                items={STATUS_FILTER_OPTIONS}
                value={statusFilter}
                onValueChange={(value) => {
                  if (isStatusFilter(value)) {
                    setStatusFilter(value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter by Status"
                  title="Filter employees by status"
                  className="h-9 w-40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                items={departmentOptions}
                value={departmentFilter}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setDepartmentFilter(value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter by Department"
                  title="Filter employees by department"
                  className="h-9 w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {departmentOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                items={teamSelectOptions}
                value={teamFilter}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setTeamFilter(value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter by Team"
                  title="Filter employees by team"
                  className="h-9 w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {teamSelectOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <p className="m-0 text-sm text-muted-foreground">{countLabel}</p>
            </div>
          </div>

          <EmployeeTable
            employees={visibleEmployees}
            tab={tab}
            sort={sort}
            onSort={handleSort}
            onOpen={handleOpenEmployee}
            onEdit={openEditEmployee}
            onArchive={(employee) => {
              void handleArchive(employee);
            }}
            onRestore={(employee) => {
              void handleRestore(employee);
            }}
            onRemove={setDeleteTarget}
            hasAnyInTab={tabTotal > 0}
            hasActiveFilters={filtersActive}
            onClearFilters={clearFilters}
            onAdd={openAddEmployee}
            onBulkAdd={() => setBulkOpen(true)}
            onManageLists={() => setManageOpen(true)}
            hasDepartments={departments.length > 0}
          />
        </>
      )}

      <EmployeeDialog
        open={employeeDialog.open}
        employee={employeeDialog.employee}
        employees={employees}
        departments={departments}
        onOpenChange={(open) =>
          setEmployeeDialog((current) => ({
            open,
            employee: open ? current.employee : null,
          }))
        }
        onManageLists={() => setManageOpen(true)}
        onSubmit={handleEmployeeSubmit}
      />

      <ManageListsDialog
        open={manageOpen}
        departments={departments}
        noteTypes={noteTypes}
        onOpenChange={setManageOpen}
        onAddDepartment={addDepartment}
        onRenameDepartment={renameDepartment}
        onDeleteDepartment={removeDepartment}
        onAddTeam={addTeam}
        onRenameTeam={renameTeam}
        onDeleteTeam={removeTeam}
        onAddNoteType={addNoteType}
        onRenameNoteType={renameNoteType}
        onDeleteNoteType={removeNoteType}
      />

      <BulkAddDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onImport={bulkImport}
        onImported={handleBulkImported}
      />

      <ExportDialog
        open={exportOpen}
        count={visibleEmployees.length}
        onOpenChange={setExportOpen}
        onExport={handleExport}
      />

      <EmployeeDeleteDialog
        open={deleteTarget !== null}
        employee={deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={async (employee) => {
          await removeEmployee(employee.id);
        }}
      />
    </section>
  );
}
