# SuperTools — Roadmap

Tools planned for and delivered in SuperTools.

## Delivered Tools

### Vault

Built in Milestone 13. A local file vault to store various types of files.

- Users upload files (drag-and-drop or file picker); files are stored locally
  in the app data directory (`<dataDir>/vault/`).
- Metadata is extracted automatically without AI: **File Name**, **Type**
  (MIME type + extension), **Size**, **Created Date** (upload timestamp), and
  **Last Modified Date** (from the original file).
- **Nested folders** support create, rename, move, and delete; files without a
  folder live under **All Files**, and deleting a folder leaves its files under
  All Files.
- **Free-form tags** support assigning multiple tags per file, filtering by one
  or more tags, renaming/deleting tags, and viewing tag counts.
- Files can be pinned/favorited; favorites sort first and can be filtered.
- Search, type/folder/tag filters, sorting, preview/details, download, delete
  confirmation, bulk move/tag/delete, and Backup/Restore coverage.

### Project

Implemented as Milestone 16. A tool for users to manage projects.

- Create, organize, and track projects.
- Manage project details, progress, tasks, milestones, attachments, and Gantt timelines.
- Search/filter/sort projects and export list/detail views.

## Status

| Tool / Area | Status |
| --- | --- |
| Vault | Implemented (Milestone 13) |
| Reliability, hardening & Playwright smoke tests | Implemented (Milestone 15) |
| Project | Implemented (Milestone 16) |
