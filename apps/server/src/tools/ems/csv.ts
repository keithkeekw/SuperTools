import type { DatabaseSync } from 'node:sqlite';
import { parse } from 'csv-parse/sync';
import type {
  BulkImportEmployeeError,
  BulkImportEmployeesResponse,
} from '@supertools/shared';
import {
  EmsError,
  insertPreparedEmployees,
  listDepartments,
  parseEmployeeInput,
  type NormalizedEmployeeInput,
} from './repository.ts';

type CsvField =
  | 'fullLegalName'
  | 'alsoKnownAs'
  | 'employeeId'
  | 'email'
  | 'department'
  | 'team'
  | 'birthDate'
  | 'dateJoined'
  | 'status';

const TEMPLATE_HEADERS = [
  'Full Legal Name',
  'Also Known As',
  'Employee ID',
  'Email Address',
  'Department',
  'Team',
  'Birth Date',
  'Date Joined',
  'Status',
] as const;

const HEADER_ALIASES: Record<string, CsvField> = {
  fulllegalname: 'fullLegalName',
  alsoknownas: 'alsoKnownAs',
  employeeid: 'employeeId',
  emailaddress: 'email',
  email: 'email',
  department: 'department',
  team: 'team',
  birthdate: 'birthDate',
  datejoined: 'dateJoined',
  status: 'status',
};

const REQUIRED_COLUMNS: { field: CsvField; label: string }[] = [
  { field: 'fullLegalName', label: 'Full Legal Name' },
  { field: 'employeeId', label: 'Employee ID' },
  { field: 'email', label: 'Email Address' },
  { field: 'department', label: 'Department' },
  { field: 'dateJoined', label: 'Date Joined' },
];

function normalizeHeader(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

export function buildEmployeeCsvTemplate(): string {
  return `${TEMPLATE_HEADERS.join(',')}\n`;
}

export function importEmployeesFromCsv(
  db: DatabaseSync,
  csv: unknown,
): BulkImportEmployeesResponse {
  if (typeof csv !== 'string' || csv.trim().length === 0) {
    throw new EmsError(400, 'CSV file is empty.');
  }

  let records: string[][];
  try {
    records = parse(csv, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
    }) as string[][];
  } catch {
    throw new EmsError(
      400,
      'CSV file could not be parsed. Check the file format and try again.',
    );
  }

  if (records.length === 0) {
    throw new EmsError(400, 'CSV file is empty.');
  }

  const headerRow = records[0] ?? [];
  const columnIndex: Partial<Record<CsvField, number>> = {};
  for (let index = 0; index < headerRow.length; index += 1) {
    const field = HEADER_ALIASES[normalizeHeader(headerRow[index] ?? '')];
    if (!field) {
      continue;
    }
    if (columnIndex[field] !== undefined) {
      throw new EmsError(400, 'CSV header contains a duplicate column.');
    }
    columnIndex[field] = index;
  }

  const missing = REQUIRED_COLUMNS.filter(
    (column) => columnIndex[column.field] === undefined,
  );
  if (missing.length > 0) {
    throw new EmsError(
      400,
      `CSV is missing required columns: ${missing.map((column) => column.label).join(', ')}.`,
    );
  }

  const dataRows = records.slice(1);
  if (dataRows.length === 0) {
    throw new EmsError(400, 'CSV file contains no employee rows.');
  }

  const departments = listDepartments(db);
  const departmentsByName = new Map(
    departments.map((department) => [
      department.name.toLocaleLowerCase(),
      department,
    ]),
  );

  const errors: BulkImportEmployeeError[] = [];
  const prepared: NormalizedEmployeeInput[] = [];
  const seenEmployeeIds = new Set<string>();

  dataRows.forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 2;

    if (row.length !== headerRow.length) {
      errors.push({
        row: rowNumber,
        message: `Expected ${headerRow.length} columns but found ${row.length}.`,
      });
      return;
    }

    const value = (field: CsvField): string => {
      const index = columnIndex[field];
      return index === undefined ? '' : (row[index] ?? '').trim();
    };

    const departmentName = value('department');
    if (departmentName.length === 0) {
      errors.push({ row: rowNumber, message: 'Department is required.' });
      return;
    }
    const department = departmentsByName.get(departmentName.toLocaleLowerCase());
    if (!department) {
      errors.push({
        row: rowNumber,
        message: `Department "${departmentName}" was not found.`,
      });
      return;
    }

    const teamName = value('team');
    let teamId: string | null = null;
    if (teamName.length > 0) {
      const team = department.teams.find(
        (item) => item.name.toLocaleLowerCase() === teamName.toLocaleLowerCase(),
      );
      if (!team) {
        errors.push({
          row: rowNumber,
          message: `Team "${teamName}" was not found in department "${department.name}".`,
        });
        return;
      }
      teamId = team.id;
    }

    const employeeId = value('employeeId');
    const employeeIdKey = employeeId.toLocaleLowerCase();
    if (employeeIdKey.length > 0) {
      if (seenEmployeeIds.has(employeeIdKey)) {
        errors.push({
          row: rowNumber,
          message: `Employee ID "${employeeId}" appears more than once in the file.`,
        });
        return;
      }
      seenEmployeeIds.add(employeeIdKey);
    }

    try {
      const normalized = parseEmployeeInput(db, {
        fullLegalName: value('fullLegalName'),
        alsoKnownAs: value('alsoKnownAs') || null,
        employeeId,
        email: value('email'),
        departmentId: department.id,
        teamId,
        birthDate: value('birthDate') || null,
        dateJoined: value('dateJoined'),
        status: value('status'),
      });
      prepared.push(normalized);
    } catch (error) {
      if (error instanceof EmsError) {
        errors.push({ row: rowNumber, message: error.message });
      } else {
        throw error;
      }
    }
  });

  if (errors.length > 0) {
    throw new EmsError(
      400,
      'CSV contains validation errors. No employees were imported.',
      errors,
    );
  }

  const imported = insertPreparedEmployees(db, prepared);
  return { imported };
}
