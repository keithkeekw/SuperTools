import type {
  EmsNoteExportFormat,
  EmsNoteSentiment,
  EmsNoteStatus,
  Employee,
  EmployeeStatus,
  TodoPriority,
  TodoProgress,
  TodoStatus,
} from '@supertools/shared';
import type { ExportMarkdownBlock } from './notes-export-markdown.ts';

export interface ExportMetaField {
  label: string;
  value: string;
}

export interface ExportTodoItem {
  title: string;
  done: boolean;
  details: string;
}

export interface ExportNoteSection {
  index: number;
  heading?: string;
  meta: ExportMetaField[];
  body: string;
  blocks: ExportMarkdownBlock[];
  todos?: ExportTodoItem[];
}

export interface ExportDocument {
  title: string;
  profile?: ExportMetaField[];
  profileHeading?: string;
  notesHeading?: string;
  notes: ExportNoteSection[];
  footerText: string;
  description: string;
}

export const EXPORT_FORMAT_LABELS: Record<EmsNoteExportFormat, string> = {
  md: 'Markdown',
  docx: 'DOCX',
  pdf: 'PDF',
};

export function formatIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

export function formatExportStamp(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function employeeStatusLabel(status: EmployeeStatus): string {
  switch (status) {
    case 'hired':
      return 'Hired';
    case 'probation':
      return 'Probation';
    case 'pip':
      return 'PIP';
    case 'terminated':
      return 'Terminated';
  }
}

export function noteSentimentLabel(sentiment: EmsNoteSentiment): string {
  switch (sentiment) {
    case 'positive':
      return 'Positive';
    case 'neutral':
      return 'Neutral';
    case 'negative':
      return 'Negative';
  }
}

export function noteStatusLabel(status: EmsNoteStatus): string {
  switch (status) {
    case 'backlog':
      return 'Backlog';
    case 'ongoing':
      return 'Ongoing';
    case 'pending':
      return 'Pending';
    case 'completed':
      return 'Completed';
  }
}

function todoPriorityLabel(priority: TodoPriority): string {
  switch (priority) {
    case 'high':
      return 'High';
    case 'medium':
      return 'Medium';
    case 'low':
      return 'Low';
  }
}

function todoProgressLabel(progress: TodoProgress): string {
  switch (progress) {
    case 'open':
      return 'Open';
    case 'in_progress':
      return 'In Progress';
    case 'pending':
      return 'Pending';
    case 'on_hold':
      return 'On-Hold';
  }
}

function todoStatusLabel(status: TodoStatus): string {
  return status === 'done' ? 'Done' : 'Active';
}

export function buildEmployeeProfile(employee: Employee): ExportMetaField[] {
  return [
    { label: 'Full Legal Name', value: employee.fullLegalName },
    { label: 'Also Known As', value: employee.alsoKnownAs ?? '—' },
    { label: 'Employee ID', value: employee.employeeId },
    { label: 'Email Address', value: employee.email },
    { label: 'Department', value: employee.departmentName },
    { label: 'Team', value: employee.teamName ?? '—' },
    { label: 'Birth Date', value: employee.birthDate ?? '—' },
    { label: 'Date Joined', value: formatIsoDate(employee.dateJoined) },
    { label: 'Status', value: employeeStatusLabel(employee.status) },
    {
      label: 'Archived',
      value: employee.archived
        ? employee.archivedAt
          ? `Yes (${formatTimestamp(employee.archivedAt)})`
          : 'Yes'
        : 'No',
    },
  ];
}

export function buildTodoItem(row: {
  title: string;
  priority: TodoPriority;
  progress: TodoProgress;
  status: TodoStatus;
  dueDate: string | null;
  completedAt: string | null;
}): ExportTodoItem {
  const parts = [
    `Priority: ${todoPriorityLabel(row.priority)}`,
    `Progress: ${todoProgressLabel(row.progress)}`,
    `Status: ${todoStatusLabel(row.status)}`,
  ];
  if (row.dueDate) {
    parts.push(`Due Date: ${formatIsoDate(row.dueDate)}`);
  }
  if (row.status === 'done' && row.completedAt) {
    parts.push(`Completed: ${formatTimestamp(row.completedAt)}`);
  }
  return {
    title: row.title,
    done: row.status === 'done',
    details: parts.join(' · '),
  };
}
