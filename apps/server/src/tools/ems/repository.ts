import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  BulkImportEmployeeError,
  EmsDepartment,
  EmsTeam,
  Employee,
  EmployeeStatus,
} from '@supertools/shared';

export class EmsError extends Error {
  readonly status: number;
  readonly errors?: BulkImportEmployeeError[];

  constructor(status: number, message: string, errors?: BulkImportEmployeeError[]) {
    super(message);
    this.name = 'EmsError';
    this.status = status;
    this.errors = errors;
  }
}

const MAX_NAME_LENGTH = 200;
const MAX_EMPLOYEE_ID_LENGTH = 64;
const MAX_EMAIL_LENGTH = 254;
const MAX_ORG_NAME_LENGTH = 100;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface DepartmentRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface TeamRow {
  id: string;
  department_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface EmployeeRow {
  id: string;
  full_legal_name: string;
  also_known_as: string | null;
  employee_id: string;
  email: string;
  department_id: string;
  department_name: string;
  team_id: string | null;
  team_name: string | null;
  birth_date: string | null;
  date_joined: string;
  status: EmployeeStatus;
  archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NormalizedEmployeeInput {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function rowToTeam(row: TeamRow): EmsTeam {
  return {
    id: row.id,
    departmentId: row.department_id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    fullLegalName: row.full_legal_name,
    alsoKnownAs: row.also_known_as,
    employeeId: row.employee_id,
    email: row.email,
    departmentId: row.department_id,
    departmentName: row.department_name,
    teamId: row.team_id,
    teamName: row.team_name,
    birthDate: row.birth_date,
    dateJoined: row.date_joined,
    status: row.status,
    archived: row.archived === 1,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// --- Departments & teams ----------------------------------------------------

function normalizeDepartmentName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Department name is required.');
  }
  const name = value.trim();
  if (name.length === 0) {
    throw new EmsError(400, 'Department name is required.');
  }
  if (name.length > MAX_ORG_NAME_LENGTH) {
    throw new EmsError(400, 'Department name must be 100 characters or fewer.');
  }
  return name;
}

function normalizeTeamName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Team name is required.');
  }
  const name = value.trim();
  if (name.length === 0) {
    throw new EmsError(400, 'Team name is required.');
  }
  if (name.length > MAX_ORG_NAME_LENGTH) {
    throw new EmsError(400, 'Team name must be 100 characters or fewer.');
  }
  return name;
}

function departmentNameExists(
  db: DatabaseSync,
  name: string,
  excludeId: string,
): boolean {
  const row = db
    .prepare('SELECT id FROM departments WHERE lower(name) = lower(?) AND id <> ?')
    .get(name, excludeId) as { id: string } | undefined;
  return row !== undefined;
}

function teamNameExists(
  db: DatabaseSync,
  departmentId: string,
  name: string,
  excludeId: string,
): boolean {
  const row = db
    .prepare(
      `SELECT id FROM teams
       WHERE department_id = ? AND lower(name) = lower(?) AND id <> ?`,
    )
    .get(departmentId, name, excludeId) as { id: string } | undefined;
  return row !== undefined;
}

export function listDepartments(db: DatabaseSync): EmsDepartment[] {
  const departmentRows = db
    .prepare('SELECT * FROM departments ORDER BY lower(name) ASC, id ASC')
    .all() as unknown as DepartmentRow[];
  const teamRows = db
    .prepare('SELECT * FROM teams ORDER BY lower(name) ASC, id ASC')
    .all() as unknown as TeamRow[];

  const teamsByDepartment = new Map<string, EmsTeam[]>();
  for (const row of teamRows) {
    const teams = teamsByDepartment.get(row.department_id) ?? [];
    teams.push(rowToTeam(row));
    teamsByDepartment.set(row.department_id, teams);
  }

  return departmentRows.map((row) => ({
    id: row.id,
    name: row.name,
    teams: teamsByDepartment.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export function getDepartment(
  db: DatabaseSync,
  id: string,
): EmsDepartment | undefined {
  const row = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
    | DepartmentRow
    | undefined;
  if (!row) {
    return undefined;
  }
  const teamRows = db
    .prepare(
      'SELECT * FROM teams WHERE department_id = ? ORDER BY lower(name) ASC, id ASC',
    )
    .all(id) as unknown as TeamRow[];
  return {
    id: row.id,
    name: row.name,
    teams: teamRows.map(rowToTeam),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createDepartment(db: DatabaseSync, input: unknown): EmsDepartment {
  if (!isRecord(input)) {
    throw new EmsError(400, 'Department name is required.');
  }
  const name = normalizeDepartmentName(input.name);
  if (departmentNameExists(db, name, '')) {
    throw new EmsError(409, 'Department already exists.');
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO departments (id, name, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run(id, name, now, now);
  return getDepartment(db, id)!;
}

export function renameDepartment(
  db: DatabaseSync,
  id: string,
  input: unknown,
): EmsDepartment | undefined {
  const current = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
    | DepartmentRow
    | undefined;
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Department name is required.');
  }
  const name = normalizeDepartmentName(input.name);
  if (departmentNameExists(db, name, id)) {
    throw new EmsError(409, 'Department already exists.');
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE departments SET name = ?, updated_at = ? WHERE id = ?').run(
    name,
    now,
    id,
  );
  return getDepartment(db, id);
}

export function deleteDepartment(db: DatabaseSync, id: string): boolean {
  const current = db.prepare('SELECT id FROM departments WHERE id = ?').get(id);
  if (!current) {
    return false;
  }
  const teamCount = db
    .prepare('SELECT COUNT(*) AS count FROM teams WHERE department_id = ?')
    .get(id) as { count: number };
  const employeeCount = db
    .prepare('SELECT COUNT(*) AS count FROM employees WHERE department_id = ?')
    .get(id) as { count: number };
  if (teamCount.count > 0 || employeeCount.count > 0) {
    throw new EmsError(
      409,
      'Cannot delete this department while it has teams or employees.',
    );
  }
  db.prepare('DELETE FROM departments WHERE id = ?').run(id);
  return true;
}

export function getTeam(db: DatabaseSync, id: string): EmsTeam | undefined {
  const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as
    | TeamRow
    | undefined;
  return row ? rowToTeam(row) : undefined;
}

export function createTeam(
  db: DatabaseSync,
  departmentId: string,
  input: unknown,
): EmsTeam {
  const department = db
    .prepare('SELECT id FROM departments WHERE id = ?')
    .get(departmentId);
  if (!department) {
    throw new EmsError(404, 'Department not found.');
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Team name is required.');
  }
  const name = normalizeTeamName(input.name);
  if (teamNameExists(db, departmentId, name, '')) {
    throw new EmsError(409, 'Team already exists in this department.');
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO teams (id, department_id, name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, departmentId, name, now, now);
  return getTeam(db, id)!;
}

export function renameTeam(
  db: DatabaseSync,
  id: string,
  input: unknown,
): EmsTeam | undefined {
  const current = db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as
    | TeamRow
    | undefined;
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Team name is required.');
  }
  const name = normalizeTeamName(input.name);
  if (teamNameExists(db, current.department_id, name, id)) {
    throw new EmsError(409, 'Team already exists in this department.');
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE teams SET name = ?, updated_at = ? WHERE id = ?').run(
    name,
    now,
    id,
  );
  return getTeam(db, id);
}

export function deleteTeam(db: DatabaseSync, id: string): boolean {
  const current = db.prepare('SELECT id FROM teams WHERE id = ?').get(id);
  if (!current) {
    return false;
  }
  const employeeCount = db
    .prepare('SELECT COUNT(*) AS count FROM employees WHERE team_id = ?')
    .get(id) as { count: number };
  if (employeeCount.count > 0) {
    throw new EmsError(
      409,
      'Cannot delete this team while employees are assigned to it.',
    );
  }
  db.prepare('DELETE FROM teams WHERE id = ?').run(id);
  return true;
}

// --- Employee validation ----------------------------------------------------

export function parseBirthDate(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Birth date must be a valid DD/MM date.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const match = /^(\d{1,2})\/(\d{1,2})$/.exec(trimmed);
  if (!match) {
    throw new EmsError(400, 'Birth date must be a valid DD/MM date.');
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new EmsError(400, 'Birth date must be a valid DD/MM date.');
  }
  const maxDay = new Date(Date.UTC(2000, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) {
    throw new EmsError(400, 'Birth date must be a valid DD/MM date.');
  }
  return `${pad2(day)}/${pad2(month)}`;
}

export function parseDateJoined(value: unknown): string {
  if (value === undefined || value === null) {
    throw new EmsError(400, 'Date joined is required.');
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Date joined must be a valid DD/MM/YYYY date.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new EmsError(400, 'Date joined is required.');
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) {
    throw new EmsError(400, 'Date joined must be a valid DD/MM/YYYY date.');
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12) {
    throw new EmsError(400, 'Date joined must be a valid DD/MM/YYYY date.');
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new EmsError(400, 'Date joined must be a valid DD/MM/YYYY date.');
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function normalizeEmployeeStatus(
  value: unknown,
  fallback: EmployeeStatus,
): EmployeeStatus {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Status must be Hired, Probation, PIP, or Terminated.');
  }
  const normalized = value.trim().toLocaleLowerCase();
  if (normalized.length === 0) {
    return fallback;
  }
  if (normalized === 'hired') {
    return 'hired';
  }
  if (normalized === 'probation') {
    return 'probation';
  }
  if (normalized === 'pip') {
    return 'pip';
  }
  if (normalized === 'terminated') {
    return 'terminated';
  }
  throw new EmsError(400, 'Status must be Hired, Probation, PIP, or Terminated.');
}

function normalizeFullLegalName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Full legal name is required.');
  }
  const name = value.trim();
  if (name.length === 0) {
    throw new EmsError(400, 'Full legal name is required.');
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw new EmsError(400, 'Full legal name must be 200 characters or fewer.');
  }
  return name;
}

function normalizeAlsoKnownAs(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Also known as must be text.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new EmsError(400, 'Also known as must be 200 characters or fewer.');
  }
  return trimmed;
}

function normalizeEmployeeId(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Employee ID is required.');
  }
  const id = value.trim();
  if (id.length === 0) {
    throw new EmsError(400, 'Employee ID is required.');
  }
  if (id.length > MAX_EMPLOYEE_ID_LENGTH) {
    throw new EmsError(400, 'Employee ID must be 64 characters or fewer.');
  }
  return id;
}

function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Email address is required.');
  }
  const email = value.trim();
  if (email.length === 0) {
    throw new EmsError(400, 'Email address is required.');
  }
  if (email.length > MAX_EMAIL_LENGTH) {
    throw new EmsError(400, 'Email address must be 254 characters or fewer.');
  }
  if (!EMAIL_PATTERN.test(email)) {
    throw new EmsError(400, 'Enter a valid email address.');
  }
  return email;
}

function normalizeRequiredId(value: unknown, message: string): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, message);
  }
  const id = value.trim();
  if (id.length === 0) {
    throw new EmsError(400, message);
  }
  return id;
}

function normalizeOptionalId(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Select a valid team.');
  }
  const id = value.trim();
  return id.length > 0 ? id : null;
}

export function parseEmployeeInput(
  db: DatabaseSync,
  input: unknown,
  options: { excludeId?: string; existing?: Employee } = {},
): NormalizedEmployeeInput {
  if (!isRecord(input)) {
    throw new EmsError(400, 'Employee details must be an object.');
  }
  const existing = options.existing;

  const fullLegalName =
    existing && !('fullLegalName' in input)
      ? existing.fullLegalName
      : normalizeFullLegalName(input.fullLegalName);
  const alsoKnownAs =
    existing && !('alsoKnownAs' in input)
      ? existing.alsoKnownAs
      : normalizeAlsoKnownAs(input.alsoKnownAs);
  const employeeId =
    existing && !('employeeId' in input)
      ? existing.employeeId
      : normalizeEmployeeId(input.employeeId);
  const email =
    existing && !('email' in input) ? existing.email : normalizeEmail(input.email);
  const departmentId =
    existing && !('departmentId' in input)
      ? existing.departmentId
      : normalizeRequiredId(input.departmentId, 'Department is required.');

  const department = db
    .prepare('SELECT id FROM departments WHERE id = ?')
    .get(departmentId) as { id: string } | undefined;
  if (!department) {
    throw new EmsError(400, 'Select a valid department.');
  }

  const teamId =
    existing && !('teamId' in input)
      ? existing.teamId
      : normalizeOptionalId(input.teamId);
  if (teamId !== null) {
    const team = db
      .prepare('SELECT id, department_id FROM teams WHERE id = ?')
      .get(teamId) as { id: string; department_id: string } | undefined;
    if (!team) {
      throw new EmsError(400, 'Select a valid team.');
    }
    if (team.department_id !== departmentId) {
      throw new EmsError(
        400,
        'Selected team does not belong to the selected department.',
      );
    }
  }

  const birthDate =
    existing && !('birthDate' in input)
      ? existing.birthDate
      : parseBirthDate(input.birthDate);
  const dateJoined =
    existing && !('dateJoined' in input)
      ? existing.dateJoined
      : parseDateJoined(input.dateJoined);
  const status =
    existing && !('status' in input)
      ? existing.status
      : normalizeEmployeeStatus(input.status, existing?.status ?? 'hired');

  const duplicate = db
    .prepare(
      'SELECT id FROM employees WHERE lower(employee_id) = lower(?) AND id <> ?',
    )
    .get(employeeId, options.excludeId ?? '') as { id: string } | undefined;
  if (duplicate) {
    throw new EmsError(409, 'Employee ID already exists.');
  }

  return {
    fullLegalName,
    alsoKnownAs,
    employeeId,
    email,
    departmentId,
    teamId,
    birthDate,
    dateJoined,
    status,
  };
}

// --- Employees --------------------------------------------------------------

const EMPLOYEE_SELECT = `
  SELECT e.*, d.name AS department_name, t.name AS team_name
  FROM employees e
  JOIN departments d ON d.id = e.department_id
  LEFT JOIN teams t ON t.id = e.team_id
`;

export function listEmployees(db: DatabaseSync): Employee[] {
  const rows = db
    .prepare(
      `${EMPLOYEE_SELECT}
       ORDER BY e.archived ASC, lower(e.full_legal_name) ASC, lower(e.employee_id) ASC`,
    )
    .all() as unknown as EmployeeRow[];
  return rows.map(rowToEmployee);
}

export function getEmployee(db: DatabaseSync, id: string): Employee | undefined {
  const row = db
    .prepare(`${EMPLOYEE_SELECT} WHERE e.id = ?`)
    .get(id) as EmployeeRow | undefined;
  return row ? rowToEmployee(row) : undefined;
}

function insertNormalizedEmployee(
  db: DatabaseSync,
  input: NormalizedEmployeeInput,
  now: string,
): string {
  const id = randomUUID();
  const archived = input.status === 'terminated';
  db.prepare(
    `INSERT INTO employees (
      id, full_legal_name, also_known_as, employee_id, email, department_id,
      team_id, birth_date, date_joined, status, archived, archived_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.fullLegalName,
    input.alsoKnownAs,
    input.employeeId,
    input.email,
    input.departmentId,
    input.teamId,
    input.birthDate,
    input.dateJoined,
    input.status,
    archived ? 1 : 0,
    archived ? now : null,
    now,
    now,
  );
  return id;
}

export function createEmployee(db: DatabaseSync, input: unknown): Employee {
  const normalized = parseEmployeeInput(db, input);
  const id = insertNormalizedEmployee(db, normalized, new Date().toISOString());
  return getEmployee(db, id)!;
}

export function insertPreparedEmployees(
  db: DatabaseSync,
  inputs: NormalizedEmployeeInput[],
): number {
  if (inputs.length === 0) {
    return 0;
  }
  const now = new Date().toISOString();
  inTransaction(db, () => {
    for (const input of inputs) {
      insertNormalizedEmployee(db, input, now);
    }
  });
  return inputs.length;
}

export function updateEmployee(
  db: DatabaseSync,
  id: string,
  input: unknown,
): Employee | undefined {
  const current = getEmployee(db, id);
  if (!current) {
    return undefined;
  }
  const normalized = parseEmployeeInput(db, input, {
    excludeId: id,
    existing: current,
  });

  const now = new Date().toISOString();
  let archived = current.archived;
  let archivedAt = current.archivedAt;

  if (normalized.status === 'terminated') {
    archived = true;
    archivedAt = archivedAt ?? now;
  } else if (current.status === 'terminated') {
    archived = false;
    archivedAt = null;
  }

  db.prepare(
    `UPDATE employees SET
      full_legal_name = ?, also_known_as = ?, employee_id = ?, email = ?,
      department_id = ?, team_id = ?, birth_date = ?, date_joined = ?,
      status = ?, archived = ?, archived_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    normalized.fullLegalName,
    normalized.alsoKnownAs,
    normalized.employeeId,
    normalized.email,
    normalized.departmentId,
    normalized.teamId,
    normalized.birthDate,
    normalized.dateJoined,
    normalized.status,
    archived ? 1 : 0,
    archivedAt,
    now,
    id,
  );

  return getEmployee(db, id);
}

export function archiveEmployee(
  db: DatabaseSync,
  id: string,
): Employee | undefined {
  const current = getEmployee(db, id);
  if (!current) {
    return undefined;
  }
  if (current.archived) {
    return current;
  }
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE employees SET archived = 1, archived_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(now, now, id);
  return getEmployee(db, id);
}

export function restoreEmployee(
  db: DatabaseSync,
  id: string,
): Employee | undefined {
  const current = getEmployee(db, id);
  if (!current) {
    return undefined;
  }
  if (!current.archived && current.status !== 'terminated') {
    return current;
  }
  const now = new Date().toISOString();
  const nextStatus: EmployeeStatus =
    current.status === 'terminated' ? 'hired' : current.status;
  db.prepare(
    `UPDATE employees SET
      archived = 0, archived_at = NULL, status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nextStatus, now, id);
  return getEmployee(db, id);
}

export function deleteEmployee(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
