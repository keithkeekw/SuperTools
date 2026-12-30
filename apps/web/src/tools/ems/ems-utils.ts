import type { EmsDepartment, Employee, EmployeeStatus } from '@supertools/shared';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const STATUS_OPTIONS: { value: EmployeeStatus; label: string }[] = [
  { value: 'hired', label: 'Hired' },
  { value: 'probation', label: 'Probation' },
  { value: 'pip', label: 'PIP' },
  { value: 'terminated', label: 'Terminated' },
];

export type EmployeeSortKey =
  | 'fullLegalName'
  | 'employeeId'
  | 'email'
  | 'departmentName'
  | 'teamName'
  | 'birthDate'
  | 'dateJoined'
  | 'status';

export type SortDirection = 'asc' | 'desc';
export type EmployeeTab = 'active' | 'archived';
export type EmployeeStatusFilter = 'all' | EmployeeStatus;

export interface EmployeeSort {
  key: EmployeeSortKey;
  direction: SortDirection;
}

export interface EmployeeFilters {
  tab: EmployeeTab;
  search: string;
  status: EmployeeStatusFilter;
  departmentId: string;
  teamId: string;
  sort: EmployeeSort;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function statusLabel(status: EmployeeStatus): string {
  if (status === 'hired') {
    return 'Hired';
  }
  if (status === 'probation') {
    return 'Probation';
  }
  if (status === 'pip') {
    return 'PIP';
  }
  return 'Terminated';
}

export function employeeStatusBadgeClass(status: EmployeeStatus): string {
  if (status === 'hired') {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (status === 'probation') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  if (status === 'pip') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  return 'border-destructive/25 bg-destructive/10 text-destructive';
}

export function formatJoinedDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatBirthDate(value: string | null): string {
  return value ?? '—';
}

export function normalizeBirthDateInput(raw: string): {
  normalized: string | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { normalized: null, error: null };
  }
  const match = /^(\d{1,2})\/(\d{1,2})$/.exec(trimmed);
  if (!match) {
    return { normalized: null, error: 'Birth date must be a valid DD/MM date.' };
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return { normalized: null, error: 'Birth date must be a valid DD/MM date.' };
  }
  const maxDay = new Date(Date.UTC(2000, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) {
    return { normalized: null, error: 'Birth date must be a valid DD/MM date.' };
  }
  return { normalized: `${pad2(day)}/${pad2(month)}`, error: null };
}

export function normalizeDateJoinedInput(raw: string): {
  iso: string | null;
  formatted: string | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { iso: null, formatted: null, error: 'Date joined is required.' };
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) {
    return {
      iso: null,
      formatted: null,
      error: 'Date joined must be a valid DD/MM/YYYY date.',
    };
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12) {
    return {
      iso: null,
      formatted: null,
      error: 'Date joined must be a valid DD/MM/YYYY date.',
    };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return {
      iso: null,
      formatted: null,
      error: 'Date joined must be a valid DD/MM/YYYY date.',
    };
  }
  return {
    iso: `${year}-${pad2(month)}-${pad2(day)}`,
    formatted: `${pad2(day)}/${pad2(month)}/${year}`,
    error: null,
  };
}

function birthDateSortValue(birthDate: string | null): number | null {
  if (!birthDate) {
    return null;
  }
  const match = /^(\d{2})\/(\d{2})$/.exec(birthDate);
  if (!match) {
    return null;
  }
  return Number(match[2]) * 100 + Number(match[1]);
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function compareNullable<T>(
  a: T | null,
  b: T | null,
  compare: (left: T, right: T) => number,
  direction: SortDirection,
): number {
  if (a === null && b === null) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return compare(a, b) * (direction === 'asc' ? 1 : -1);
}

function compareEmployees(a: Employee, b: Employee, sort: EmployeeSort): number {
  const direction = sort.direction;
  switch (sort.key) {
    case 'fullLegalName':
      return compareText(a.fullLegalName, b.fullLegalName) * (direction === 'asc' ? 1 : -1);
    case 'employeeId':
      return compareText(a.employeeId, b.employeeId) * (direction === 'asc' ? 1 : -1);
    case 'email':
      return compareText(a.email, b.email) * (direction === 'asc' ? 1 : -1);
    case 'departmentName':
      return compareText(a.departmentName, b.departmentName) * (direction === 'asc' ? 1 : -1);
    case 'teamName':
      return compareNullable(a.teamName, b.teamName, compareText, direction);
    case 'birthDate':
      return compareNullable(
        birthDateSortValue(a.birthDate),
        birthDateSortValue(b.birthDate),
        (left, right) => left - right,
        direction,
      );
    case 'dateJoined':
      return a.dateJoined.localeCompare(b.dateJoined) * (direction === 'asc' ? 1 : -1);
    case 'status':
      return (
        statusLabel(a.status).localeCompare(statusLabel(b.status)) *
        (direction === 'asc' ? 1 : -1)
      );
    default:
      return 0;
  }
}

export function tabEmployees(
  employees: readonly Employee[],
  tab: EmployeeTab,
): Employee[] {
  return employees.filter((employee) =>
    tab === 'archived' ? employee.archived : !employee.archived,
  );
}

export function filterAndSortEmployees(
  employees: readonly Employee[],
  filters: EmployeeFilters,
): Employee[] {
  const query = filters.search.trim().toLocaleLowerCase();

  const filtered = employees.filter((employee) => {
    if (employee.archived !== (filters.tab === 'archived')) {
      return false;
    }
    if (filters.status !== 'all' && employee.status !== filters.status) {
      return false;
    }
    if (filters.departmentId !== 'all' && employee.departmentId !== filters.departmentId) {
      return false;
    }
    if (filters.teamId !== 'all' && employee.teamId !== filters.teamId) {
      return false;
    }
    if (query.length > 0) {
      const haystack = [
        employee.fullLegalName,
        employee.alsoKnownAs ?? '',
        employee.employeeId,
        employee.email,
      ]
        .join('\n')
        .toLocaleLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => compareEmployees(a, b, filters.sort));
}

export function teamFilterOptions(
  departments: readonly EmsDepartment[],
  departmentId: string,
): { id: string; label: string }[] {
  const selected =
    departmentId === 'all'
      ? departments
      : departments.filter((department) => department.id === departmentId);
  const list = selected.flatMap((department) =>
    department.teams.map((team) => ({
      id: team.id,
      label:
        departmentId === 'all'
          ? `${team.name} — ${department.name}`
          : team.name,
    })),
  );
  return list.sort((a, b) => compareText(a.label, b.label));
}

export function hasActiveEmployeeFilters(
  search: string,
  status: EmployeeStatusFilter,
  departmentId: string,
  teamId: string,
): boolean {
  return (
    search.trim().length > 0 ||
    status !== 'all' ||
    departmentId !== 'all' ||
    teamId !== 'all'
  );
}
