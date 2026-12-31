ALTER TABLE chat_messages
  ADD COLUMN server_tool_calls_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE chat_messages
  ADD COLUMN annotations_json TEXT NOT NULL DEFAULT '[]';
