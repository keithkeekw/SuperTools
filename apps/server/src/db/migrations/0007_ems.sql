CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_departments_name_lower ON departments(lower(name));

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_teams_department_name_lower ON teams(department_id, lower(name));
CREATE INDEX idx_teams_department_id ON teams(department_id);

CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  full_legal_name TEXT NOT NULL,
  also_known_as TEXT,
  employee_id TEXT NOT NULL,
  email TEXT NOT NULL,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  team_id TEXT REFERENCES teams(id) ON DELETE RESTRICT,
  birth_date TEXT,
  date_joined TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'hired' CHECK (status IN ('hired', 'terminated')),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_employees_employee_id_lower ON employees(lower(employee_id));
CREATE INDEX idx_employees_department_id ON employees(department_id);
CREATE INDEX idx_employees_team_id ON employees(team_id);
CREATE INDEX idx_employees_archived ON employees(archived);
