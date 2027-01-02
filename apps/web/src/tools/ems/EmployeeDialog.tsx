import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  CreateEmployeeRequest,
  EmsDepartment,
  Employee,
  EmployeeStatus,
  UpdateEmployeeRequest,
} from '@supertools/shared';
import { WarningCircle } from '@phosphor-icons/react'
import { ApiError } from '@/api';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  EMAIL_PATTERN,
  STATUS_OPTIONS,
  errorMessage,
  formatJoinedDate,
  normalizeBirthDateInput,
  normalizeDateJoinedInput,
} from './ems-utils';

const NO_TEAM = '__no_team__';

type FieldKey =
  | 'fullLegalName'
  | 'alsoKnownAs'
  | 'employeeId'
  | 'email'
  | 'departmentId'
  | 'teamId'
  | 'birthDate'
  | 'dateJoined'
  | 'status';

type FieldErrors = Partial<Record<FieldKey, string>>;

export interface EmployeeFormValues {
  fullLegalName: string;
  alsoKnownAs: string | null;
  employeeId: string;
  email: string;
  departmentId: string;
  teamId: string | null;
  birthDate: string | null;
  dateJoined: string;
  status: EmployeeStatus;
}

interface EmployeeDialogProps {
  open: boolean;
  employee: Employee | null;
  employees: Employee[];
  departments: EmsDepartment[];
  onOpenChange: (open: boolean) => void;
  onManageLists: () => void;
  onSubmit: (
    values: EmployeeFormValues,
    employee: Employee | null,
  ) => Promise<void>;
}

export function toEmployeeRequest(
  values: EmployeeFormValues,
): CreateEmployeeRequest & UpdateEmployeeRequest {
  return {
    fullLegalName: values.fullLegalName,
    alsoKnownAs: values.alsoKnownAs,
    employeeId: values.employeeId,
    email: values.email,
    departmentId: values.departmentId,
    teamId: values.teamId,
    birthDate: values.birthDate,
    dateJoined: values.dateJoined,
    status: values.status,
  };
}

export function EmployeeDialog({
  open,
  employee,
  employees,
  departments,
  onOpenChange,
  onManageLists,
  onSubmit,
}: EmployeeDialogProps) {
  const [fullLegalName, setFullLegalName] = useState('');
  const [alsoKnownAs, setAlsoKnownAs] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [dateJoined, setDateJoined] = useState('');
  const [status, setStatus] = useState<EmployeeStatus>('hired');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setFullLegalName(employee?.fullLegalName ?? '');
    setAlsoKnownAs(employee?.alsoKnownAs ?? '');
    setEmployeeId(employee?.employeeId ?? '');
    setEmail(employee?.email ?? '');
    setDepartmentId(employee?.departmentId ?? '');
    setTeamId(employee?.teamId ?? '');
    setBirthDate(employee?.birthDate ?? '');
    setDateJoined(employee ? formatJoinedDate(employee.dateJoined) : '');
    setStatus(employee?.status ?? 'hired');
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, employee]);

  const selectedDepartment =
    departments.find((department) => department.id === departmentId) ?? null;
  const availableTeams = selectedDepartment?.teams ?? [];
  const teamValue =
    teamId.length > 0 && availableTeams.some((team) => team.id === teamId)
      ? teamId
      : NO_TEAM;

  const requiredFilled =
    fullLegalName.trim().length > 0 &&
    employeeId.trim().length > 0 &&
    email.trim().length > 0 &&
    departmentId.length > 0 &&
    dateJoined.trim().length > 0;

  function clearError(field: FieldKey) {
    setErrors((current) => {
      if (!(field in current)) {
        return current;
      }
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFormError(null);
  }

  function handleDepartmentChange(value: string | null) {
    const nextDepartmentId = typeof value === 'string' ? value : '';
    setDepartmentId(nextDepartmentId);
    setTeamId('');
    clearError('departmentId');
    clearError('teamId');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: FieldErrors = {};
    const trimmedName = fullLegalName.trim();
    if (trimmedName.length === 0) {
      nextErrors.fullLegalName = 'Full legal name is required.';
    } else if (trimmedName.length > 200) {
      nextErrors.fullLegalName = 'Full legal name must be 200 characters or fewer.';
    }

    const trimmedAka = alsoKnownAs.trim();
    if (trimmedAka.length > 200) {
      nextErrors.alsoKnownAs = 'Also known as must be 200 characters or fewer.';
    }

    const trimmedEmployeeId = employeeId.trim();
    if (trimmedEmployeeId.length === 0) {
      nextErrors.employeeId = 'Employee ID is required.';
    } else if (trimmedEmployeeId.length > 64) {
      nextErrors.employeeId = 'Employee ID must be 64 characters or fewer.';
    } else if (
      employees.some(
        (item) =>
          item.id !== employee?.id &&
          item.employeeId.toLocaleLowerCase() ===
            trimmedEmployeeId.toLocaleLowerCase(),
      )
    ) {
      nextErrors.employeeId = 'Employee ID already exists.';
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail.length === 0) {
      nextErrors.email = 'Email address is required.';
    } else if (trimmedEmail.length > 254) {
      nextErrors.email = 'Email address must be 254 characters or fewer.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }

    if (departmentId.length === 0) {
      nextErrors.departmentId = 'Department is required.';
    } else if (!selectedDepartment) {
      nextErrors.departmentId = 'Select a valid department.';
    }

    if (
      teamId.length > 0 &&
      (!selectedDepartment ||
        !selectedDepartment.teams.some((team) => team.id === teamId))
    ) {
      nextErrors.teamId =
        'Selected team does not belong to the selected department.';
    }

    const birthResult = normalizeBirthDateInput(birthDate);
    if (birthResult.error) {
      nextErrors.birthDate = birthResult.error;
    }
    const joinedResult = normalizeDateJoinedInput(dateJoined);
    if (joinedResult.error) {
      nextErrors.dateJoined = joinedResult.error;
    }

    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSaving(true);
    try {
      await onSubmit(
        {
          fullLegalName: trimmedName,
          alsoKnownAs: trimmedAka.length > 0 ? trimmedAka : null,
          employeeId: trimmedEmployeeId,
          email: trimmedEmail,
          departmentId,
          teamId: teamId.length > 0 ? teamId : null,
          birthDate: birthResult.normalized,
          dateJoined: joinedResult.formatted!,
          status,
        },
        employee,
      );
      onOpenChange(false);
    } catch (submitError) {
      if (
        submitError instanceof ApiError &&
        submitError.message === 'Employee ID already exists.'
      ) {
        setErrors((current) => ({
          ...current,
          employeeId: submitError.message,
        }));
      } else {
        setFormError(errorMessage(submitError));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {employee ? 'Edit Employee' : 'Add Employee'}
          </DialogTitle>
          <DialogDescription>
            {employee
              ? 'Update the details for this employee.'
              : 'Add a new employee record.'}
          </DialogDescription>
        </DialogHeader>

        {departments.length === 0 && (
          <Alert>
            <WarningCircle />
            <AlertTitle>No Departments Yet</AlertTitle>
            <AlertDescription>
              Create a department before adding employees.
            </AlertDescription>
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                title="Manage departments, teams, and note types"
                onClick={() => {
                  onOpenChange(false);
                  onManageLists();
                }}
              >
                Manage Lists
              </Button>
            </AlertAction>
          </Alert>
        )}

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={errors.fullLegalName ? true : undefined}>
              <FieldLabel htmlFor="employee-full-name">
                Full Legal Name
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Input
                id="employee-full-name"
                name="fullLegalName"
                type="text"
                className="h-10"
                placeholder="Enter the employee's full legal name"
                value={fullLegalName}
                onChange={(event) => {
                  setFullLegalName(event.target.value);
                  clearError('fullLegalName');
                }}
                maxLength={200}
                aria-invalid={errors.fullLegalName ? true : undefined}
                aria-describedby={
                  errors.fullLegalName ? 'employee-full-name-error' : undefined
                }
              />
              {errors.fullLegalName && (
                <FieldError id="employee-full-name-error">
                  {errors.fullLegalName}
                </FieldError>
              )}
            </Field>

            <Field data-invalid={errors.alsoKnownAs ? true : undefined}>
              <FieldLabel htmlFor="employee-aka">Also Known As</FieldLabel>
              <Input
                id="employee-aka"
                name="alsoKnownAs"
                type="text"
                className="h-10"
                placeholder="Optional preferred name"
                value={alsoKnownAs}
                onChange={(event) => {
                  setAlsoKnownAs(event.target.value);
                  clearError('alsoKnownAs');
                }}
                maxLength={200}
                aria-invalid={errors.alsoKnownAs ? true : undefined}
                aria-describedby={
                  errors.alsoKnownAs ? 'employee-aka-error' : undefined
                }
              />
              {errors.alsoKnownAs && (
                <FieldError id="employee-aka-error">{errors.alsoKnownAs}</FieldError>
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.employeeId ? true : undefined}>
                <FieldLabel htmlFor="employee-id">
                  Employee ID
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Input
                  id="employee-id"
                  name="employeeId"
                  type="text"
                  className="h-10"
                  placeholder="e.g. EMP-0001"
                  value={employeeId}
                  onChange={(event) => {
                    setEmployeeId(event.target.value);
                    clearError('employeeId');
                  }}
                  maxLength={64}
                  aria-invalid={errors.employeeId ? true : undefined}
                  aria-describedby={
                    errors.employeeId ? 'employee-id-error' : undefined
                  }
                />
                {errors.employeeId && (
                  <FieldError id="employee-id-error">{errors.employeeId}</FieldError>
                )}
              </Field>

              <Field data-invalid={errors.email ? true : undefined}>
                <FieldLabel htmlFor="employee-email">
                  Email Address
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Input
                  id="employee-email"
                  name="email"
                  type="email"
                  className="h-10"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearError('email');
                  }}
                  maxLength={254}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? 'employee-email-error' : undefined}
                />
                {errors.email && (
                  <FieldError id="employee-email-error">{errors.email}</FieldError>
                )}
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.departmentId ? true : undefined}>
                <FieldLabel htmlFor="employee-department">
                  Department
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={departments.map((department) => ({
                    value: department.id,
                    label: department.name,
                  }))}
                  value={departmentId.length > 0 ? departmentId : null}
                  onValueChange={handleDepartmentChange}
                  disabled={departments.length === 0}
                >
                  <SelectTrigger
                    id="employee-department"
                    className="h-10 w-full"
                    aria-invalid={errors.departmentId ? true : undefined}
                    aria-describedby={
                      errors.departmentId ? 'employee-department-error' : undefined
                    }
                  >
                    <SelectValue placeholder="Select a department" />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map((department) => (
                      <SelectItem key={department.id} value={department.id}>
                        {department.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.departmentId && (
                  <FieldError id="employee-department-error">
                    {errors.departmentId}
                  </FieldError>
                )}
              </Field>

              <Field data-invalid={errors.teamId ? true : undefined}>
                <FieldLabel htmlFor="employee-team">Team</FieldLabel>
                <Select
                  items={[
                    { value: NO_TEAM, label: 'No Team' },
                    ...availableTeams.map((team) => ({
                      value: team.id,
                      label: team.name,
                    })),
                  ]}
                  value={teamValue}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setTeamId(value === NO_TEAM ? '' : value);
                      clearError('teamId');
                    }
                  }}
                  disabled={!selectedDepartment || availableTeams.length === 0}
                >
                  <SelectTrigger
                    id="employee-team"
                    className="h-10 w-full"
                    aria-invalid={errors.teamId ? true : undefined}
                    aria-describedby={
                      errors.teamId
                        ? 'employee-team-error'
                        : 'employee-team-help'
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TEAM}>No Team</SelectItem>
                    {availableTeams.map((team) => (
                      <SelectItem key={team.id} value={team.id}>
                        {team.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.teamId ? (
                  <FieldError id="employee-team-error">{errors.teamId}</FieldError>
                ) : (
                  <FieldDescription id="employee-team-help">
                    {!selectedDepartment
                      ? 'Select a department first.'
                      : availableTeams.length === 0
                        ? 'No teams in this department.'
                        : 'Optional; select the team within the department.'}
                  </FieldDescription>
                )}
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.birthDate ? true : undefined}>
                <FieldLabel htmlFor="employee-birth-date">Birth Date</FieldLabel>
                <Input
                  id="employee-birth-date"
                  name="birthDate"
                  type="text"
                  inputMode="numeric"
                  className="h-10"
                  placeholder="DD/MM"
                  value={birthDate}
                  onChange={(event) => {
                    setBirthDate(event.target.value);
                    clearError('birthDate');
                  }}
                  aria-invalid={errors.birthDate ? true : undefined}
                  aria-describedby={
                    errors.birthDate
                      ? 'employee-birth-date-error'
                      : 'employee-birth-date-help'
                  }
                />
                {errors.birthDate ? (
                  <FieldError id="employee-birth-date-error">
                    {errors.birthDate}
                  </FieldError>
                ) : (
                  <FieldDescription id="employee-birth-date-help">
                    Optional, DD/MM without year.
                  </FieldDescription>
                )}
              </Field>

              <Field data-invalid={errors.dateJoined ? true : undefined}>
                <FieldLabel htmlFor="employee-date-joined">
                  Date Joined
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Input
                  id="employee-date-joined"
                  name="dateJoined"
                  type="text"
                  inputMode="numeric"
                  className="h-10"
                  placeholder="DD/MM/YYYY"
                  value={dateJoined}
                  onChange={(event) => {
                    setDateJoined(event.target.value);
                    clearError('dateJoined');
                  }}
                  aria-invalid={errors.dateJoined ? true : undefined}
                  aria-describedby={
                    errors.dateJoined
                      ? 'employee-date-joined-error'
                      : 'employee-date-joined-help'
                  }
                />
                {errors.dateJoined ? (
                  <FieldError id="employee-date-joined-error">
                    {errors.dateJoined}
                  </FieldError>
                ) : (
                  <FieldDescription id="employee-date-joined-help">
                    Format DD/MM/YYYY.
                  </FieldDescription>
                )}
              </Field>
            </div>

            <Field data-invalid={errors.status ? true : undefined}>
              <FieldLabel htmlFor="employee-status">
                Status
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Select
                items={STATUS_OPTIONS}
                value={status}
                onValueChange={(value) => {
                  if (
                    value === 'hired' ||
                    value === 'probation' ||
                    value === 'pip' ||
                    value === 'terminated'
                  ) {
                    setStatus(value);
                    clearError('status');
                  }
                }}
              >
                <SelectTrigger id="employee-status" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {status === 'terminated'
                  ? 'Terminated employees are archived automatically.'
                  : employee?.status === 'terminated'
                    ? 'Setting status to Hired, Probation, or PIP restores this employee to Active.'
                    : status === 'probation'
                      ? 'Probation employees appear in the Active list.'
                      : status === 'pip'
                        ? 'PIP employees appear in the Active list.'
                        : 'Hired employees appear in the Active list.'}
              </FieldDescription>
            </Field>

            {formError && (
              <Alert variant="destructive">
                <WarningCircle />
                <AlertTitle>Unable to Save Employee</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !requiredFilled}>
              {saving
                ? 'Saving…'
                : employee
                  ? 'Save Changes'
                  : 'Create Employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
