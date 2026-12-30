ALTER TABLE todos
ADD COLUMN ems_note_id TEXT REFERENCES employee_notes(id) ON DELETE SET NULL;

CREATE INDEX idx_todos_ems_note_id ON todos(ems_note_id);
