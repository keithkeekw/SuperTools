CREATE TABLE project_stakeholders (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (project_id, name)
) STRICT;

CREATE INDEX idx_project_stakeholders_project_id
  ON project_stakeholders(project_id, position);
