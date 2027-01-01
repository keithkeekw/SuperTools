import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import {
  BookmarkIcon,
  FolderKanbanIcon,
  IdCardIcon,
  ListChecksIcon,
  MessageSquareIcon,
  NotebookPenIcon,
  VaultIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * Frontend entry for a tool. Each tool lives under `src/tools/<id>/` and is
 * added to `toolRegistry` below; the sidebar Apps group and Dashboard count
 * read this list, and React Router lazy-loads its component at `path`.
 *
 * Example:
 *   {
 *     id: 'notes',
 *     name: 'Notes',
 *     description: 'Quick local notes',
 *     path: '/tools/notes',
 *     icon: NotebookPenIcon,
 *     component: lazy(() => import('./notes/NotesTool')),
 *   }
 */
export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  path: string;
  icon: LucideIcon;
  component: LazyExoticComponent<ComponentType>;
}

export const toolRegistry: readonly ToolDefinition[] = [
  {
    id: 'todos',
    name: 'Tasks',
    description: 'Capture, organize, and track tasks.',
    path: '/tools/todos',
    icon: ListChecksIcon,
    component: lazy(() => import('./todos/TodosTool')),
  },
  {
    id: 'notes',
    name: 'Notes',
    description: 'Write and organize Markdown notes.',
    path: '/tools/notes',
    icon: NotebookPenIcon,
    component: lazy(() => import('./notes/NotesTool')),
  },
  {
    id: 'ems',
    name: 'EMS',
    description: 'Employee Management System.',
    path: '/tools/ems',
    icon: IdCardIcon,
    component: lazy(() => import('./ems/EmsTool')),
  },
  {
    id: 'bookmarks',
    name: 'Bookmarks',
    description: 'Consolidate links to tools, Confluence articles, and websites.',
    path: '/tools/bookmarks',
    icon: BookmarkIcon,
    component: lazy(() => import('./bookmarks/BookmarksTool')),
  },
  {
    id: 'vault',
    name: 'Vault',
    description: 'Store and organize files locally with folders and tags.',
    path: '/tools/vault',
    icon: VaultIcon,
    component: lazy(() => import('./vault/VaultTool')),
  },
  {
    id: 'chat',
    name: 'Chat',
    description: 'Chat with the configured AI model, with plans, checkpoints, and web tools.',
    path: '/tools/chat',
    icon: MessageSquareIcon,
    component: lazy(() => import('./chat/ChatTool')),
  },
  {
    id: 'projects',
    name: 'Projects',
    description: 'Manage projects, tasks, milestones, and timelines.',
    path: '/tools/projects',
    icon: FolderKanbanIcon,
    component: lazy(() => import('./projects/ProjectsTool')),
  },
];
