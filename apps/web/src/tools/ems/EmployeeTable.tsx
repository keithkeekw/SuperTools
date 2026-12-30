import type { Employee } from '@supertools/shared';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  Building2Icon,
  ChevronsUpDownIcon,
  PencilIcon,
  PlusIcon,
  SearchXIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  employeeStatusBadgeClass,
  formatBirthDate,
  formatJoinedDate,
  statusLabel,
  type EmployeeSort,
  type EmployeeSortKey,
  type EmployeeTab,
} from './ems-utils';

interface EmployeeTableProps {
  employees: Employee[];
  tab: EmployeeTab;
  sort: EmployeeSort;
  onSort: (column: EmployeeSortKey) => void;
  onOpen: (employee: Employee) => void;
  onEdit: (employee: Employee) => void;
  onArchive: (employee: Employee) => void;
  onRestore: (employee: Employee) => void;
  onRemove: (employee: Employee) => void;
  hasAnyInTab: boolean;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onAdd: () => void;
  onBulkAdd: () => void;
  onManageLists: () => void;
  hasDepartments: boolean;
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className,
}: {
  label: string;
  column: EmployeeSortKey;
  sort: EmployeeSort;
  onSort: (column: EmployeeSortKey) => void;
  className?: string;
}) {
  const active = sort.key === column;
  const ariaSort = active
    ? sort.direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <TableHead aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label}${
          active
            ? sort.direction === 'asc'
              ? ' descending'
              : ' ascending'
            : ' ascending'
        }`}
        className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
        {active ? (
          sort.direction === 'asc' ? (
            <ArrowUpIcon className="size-3.5" />
          ) : (
            <ArrowDownIcon className="size-3.5" />
          )
        ) : (
          <ChevronsUpDownIcon className="size-3.5 text-muted-foreground" />
        )}
      </button>
    </TableHead>
  );
}

export function EmployeeTable({
  employees,
  tab,
  sort,
  onSort,
  onOpen,
  onEdit,
  onArchive,
  onRestore,
  onRemove,
  hasAnyInTab,
  hasActiveFilters,
  onClearFilters,
  onAdd,
  onBulkAdd,
  onManageLists,
  hasDepartments,
}: EmployeeTableProps) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <SortHeader
              label="Name"
              column="fullLegalName"
              sort={sort}
              onSort={onSort}
              className="min-w-44"
            />
            <SortHeader label="Employee ID" column="employeeId" sort={sort} onSort={onSort} />
            <SortHeader label="Email" column="email" sort={sort} onSort={onSort} />
            <SortHeader label="Department" column="departmentName" sort={sort} onSort={onSort} />
            <SortHeader label="Team" column="teamName" sort={sort} onSort={onSort} />
            <SortHeader label="Birth Date" column="birthDate" sort={sort} onSort={onSort} />
            <SortHeader label="Date Joined" column="dateJoined" sort={sort} onSort={onSort} />
            <SortHeader label="Status" column="status" sort={sort} onSort={onSort} />
            <TableHead className="text-right">
              <span className="text-sm font-semibold text-foreground">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>

        <TableBody>
          {employees.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={9} className="py-14 text-center whitespace-normal">
                {hasAnyInTab ? (
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <SearchXIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
                    <p className="m-0 text-base font-semibold text-foreground">
                      No Employees Found
                    </p>
                    <p className="m-0 text-sm text-muted-foreground">
                      Try adjusting your search or filters.
                    </p>
                    {hasActiveFilters && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={onClearFilters}
                      >
                        Clear Filters
                      </Button>
                    )}
                  </div>
                ) : tab === 'archived' ? (
                  <Empty className="border-0 py-0">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <ArchiveIcon aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No Archived Employees</EmptyTitle>
                      <EmptyDescription>
                        Archived employees will appear here. Terminated employees
                        are archived automatically.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Empty className="border-0 py-0">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <UsersIcon aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No Employees Yet</EmptyTitle>
                      <EmptyDescription>
                        {hasDepartments
                          ? 'Add your first employee record to get started.'
                          : 'Create a department in Manage Lists, then add your first employee.'}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {hasDepartments ? (
                          <>
                            <Button type="button" size="sm" onClick={onAdd}>
                              <PlusIcon data-icon="inline-start" />
                              Add Employee
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={onBulkAdd}
                            >
                              <UploadIcon data-icon="inline-start" />
                              Bulk Add
                            </Button>
                          </>
                        ) : (
                          <Button type="button" size="sm" onClick={onManageLists}>
                            <Building2Icon data-icon="inline-start" />
                            Manage Lists
                          </Button>
                        )}
                      </div>
                    </EmptyContent>
                  </Empty>
                )}
              </TableCell>
            </TableRow>
          ) : (
            employees.map((employee) => (
              <TableRow key={employee.id}>
                <TableCell className="min-w-44 max-w-72 whitespace-normal">
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => onOpen(employee)}
                      title={`Open employee details: ${employee.fullLegalName}`}
                      className="rounded-sm text-left text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {employee.fullLegalName}
                    </button>
                    {employee.alsoKnownAs && (
                      <span className="text-xs text-muted-foreground">
                        AKA {employee.alsoKnownAs}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell
                  className="text-sm whitespace-nowrap text-muted-foreground"
                  title={employee.employeeId}
                >
                  {employee.employeeId}
                </TableCell>
                <TableCell
                  className="max-w-56 truncate text-sm text-muted-foreground"
                  title={employee.email}
                >
                  {employee.email}
                </TableCell>
                <TableCell
                  className="text-sm whitespace-nowrap text-muted-foreground"
                  title={employee.departmentName}
                >
                  {employee.departmentName}
                </TableCell>
                <TableCell
                  className="text-sm whitespace-nowrap text-muted-foreground"
                  title={employee.teamName ?? 'No team assigned'}
                >
                  {employee.teamName ?? '—'}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                  {formatBirthDate(employee.birthDate)}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                  {formatJoinedDate(employee.dateJoined)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={cn(employeeStatusBadgeClass(employee.status))}
                    title={`Status: ${statusLabel(employee.status)}`}
                  >
                    {statusLabel(employee.status)}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${employee.fullLegalName}`}
                      title="Edit Employee"
                      onClick={() => onEdit(employee)}
                    >
                      <PencilIcon />
                    </Button>
                    {tab === 'active' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Archive ${employee.fullLegalName}`}
                        title="Archive Employee"
                        onClick={() => onArchive(employee)}
                        className="text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <ArchiveIcon />
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Restore ${employee.fullLegalName}`}
                          title="Restore Employee"
                          onClick={() => onRestore(employee)}
                          className="text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <ArchiveRestoreIcon />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${employee.fullLegalName}`}
                          title="Remove Employee"
                          onClick={() => onRemove(employee)}
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2Icon />
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
