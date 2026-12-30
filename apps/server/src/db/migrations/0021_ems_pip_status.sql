CREATE TABLE employees_new (
  id TEXT PRIMARY KEY,
  full_legal_name TEXT NOT NULL,
  also_known_as TEXT,
  employee_id TEXT NOT NULL,
  email TEXT NOT NULL,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  team_id TEXT REFERENCES teams(id) ON DELETE RESTRICT,
  birth_date TEXT,
  date_joined TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'hired'
    CHECK (status IN ('hired', 'probation', 'pip', 'terminated')),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO employees_new (
  id, full_legal_name, also_known_as, employee_id, email, department_id,
  team_id, birth_date, date_joined, status, archived, archived_at,
  created_at, updated_at
)
SELECT
  id, full_legal_name, also_known_as, employee_id, email, department_id,
  team_id, birth_date, date_joined, status, archived, archived_at,
  created_at, updated_at
FROM employees;

DROP TABLE employees;

ALTER TABLE employees_new RENAME TO employees;

CREATE UNIQUE INDEX idx_employees_employee_id_lower ON employees(lower(employee_id));
CREATE INDEX idx_employees_department_id ON employees(department_id);
CREATE INDEX idx_employees_team_id ON employees(team_id);
CREATE INDEX idx_employees_archived ON employees(archived);
