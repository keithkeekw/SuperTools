import { useMemo, useState } from 'react';
import type { VaultFile, VaultFolder, VaultTag } from '@supertools/shared';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  PencilIcon,
  PlusIcon,
  TagIcon,
  Trash2Icon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

interface FolderNode {
  folder: VaultFolder;
  children: FolderNode[];
}

function buildFolderTree(folders: readonly VaultFolder[]): FolderNode[] {
  const nodes = new Map<string, FolderNode>();
  for (const folder of folders) {
    nodes.set(folder.id, { folder, children: [] });
  }
  const roots: FolderNode[] = [];
  for (const folder of folders) {
    const node = nodes.get(folder.id)!;
    const parent = folder.parentId ? nodes.get(folder.parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortNodes = (list: FolderNode[]) => {
    list.sort((left, right) =>
      left.folder.name.localeCompare(right.folder.name, undefined, {
        sensitivity: 'base',
      }),
    );
    for (const node of list) {
      sortNodes(node.children);
    }
  };
  sortNodes(roots);
  return roots;
}

interface VaultSidebarProps {
  folders: VaultFolder[];
  tags: VaultTag[];
  files: VaultFile[];
  selectedFolder: string;
  selectedTags: string[];
  onSelectFolder: (folder: string) => void;
  onToggleTag: (tagName: string) => void;
  onNewFolder: () => void;
  onEditFolder: (folder: VaultFolder) => void;
  onDeleteFolder: (folder: VaultFolder) => void;
  onManageTags: () => void;
}

const folderButtonClass =
  'flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors';

export function VaultSidebar({
  folders,
  tags,
  files,
  selectedFolder,
  selectedTags,
  onSelectFolder,
  onToggleTag,
  onNewFolder,
  onEditFolder,
  onDeleteFolder,
  onManageTags,
}: VaultSidebarProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildFolderTree(folders), [folders]);
  const directCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) {
      if (file.folderId) {
        counts.set(file.folderId, (counts.get(file.folderId) ?? 0) + 1);
      }
    }
    return counts;
  }, [files]);

  function toggleCollapsed(id: string) {
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function renderNode(node: FolderNode, depth: number) {
    const { folder, children } = node;
    const hasChildren = children.length > 0;
    const collapsed = collapsedIds.has(folder.id);
    const selected = selectedFolder === folder.id;
    const count = directCounts.get(folder.id) ?? 0;
    return (
      <li key={folder.id}>
        <div
          className={cn(
            'group/folder flex items-center gap-0.5 rounded-md',
            selected ? 'bg-cobalt-50 text-cobalt-700 dark:bg-cobalt-950/40 dark:text-cobalt-300' : 'hover:bg-muted/60',
          )}
          style={{ paddingLeft: `${depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              aria-label={
                collapsed
                  ? `Expand folder ${folder.name}`
                  : `Collapse folder ${folder.name}`
              }
              title={collapsed ? 'Expand subfolders' : 'Collapse subfolders'}
              onClick={() => toggleCollapsed(folder.id)}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {collapsed ? (
                <ChevronRightIcon className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDownIcon className="size-3.5" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="size-5 shrink-0" aria-hidden="true" />
          )}
          <button
            type="button"
            onClick={() => onSelectFolder(folder.id)}
            title={`Show files in ${folder.name}`}
            className={cn(folderButtonClass, 'pl-0.5')}
          >
            {selected ? (
              <FolderOpenIcon className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <FolderIcon className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 truncate">{folder.name}</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {count}
            </span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Edit folder ${folder.name}`}
            title="Rename or move folder"
            onClick={() => onEditFolder(folder)}
            className="text-muted-foreground hover:text-foreground"
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Delete folder ${folder.name}`}
            title="Delete folder (files stay under All Files)"
            onClick={() => onDeleteFolder(folder)}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon />
          </Button>
        </div>
        {hasChildren && !collapsed && (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {children.map((child) => renderNode(child, depth + 1))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <aside className="flex min-w-0 flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Folders
          </h2>
          <Button
            type="button"
            variant="outline"
            size="xs"
            title="Create a new folder"
            onClick={onNewFolder}
          >
            <PlusIcon data-icon="inline-start" />
            New
          </Button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          <li>
            <button
              type="button"
              onClick={() => onSelectFolder('all')}
              title="Show all Vault files"
              className={cn(
                folderButtonClass,
                selectedFolder === 'all'
                  ? 'bg-cobalt-50 text-cobalt-700 dark:bg-cobalt-950/40 dark:text-cobalt-300'
                  : 'text-foreground hover:bg-muted/60',
              )}
            >
              <FolderOpenIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium">
                All Files
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {files.length}
              </span>
            </button>
          </li>
        </ul>
        {tree.length > 0 && (
          <ul className="m-0 mt-0.5 ml-2.5 flex list-none flex-col gap-0.5 border-l border-border/70 p-0 pl-1.5">
            {tree.map((node) => renderNode(node, 0))}
          </ul>
        )}
        {folders.length === 0 && (
          <p className="m-0 mt-2 px-2 text-xs text-muted-foreground">
            No folders yet. Create one to organize files.
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <TagIcon className="size-3.5" aria-hidden="true" />
            Tags
          </h2>
          <Button
            type="button"
            variant="outline"
            size="xs"
            title="Manage Tags"
            onClick={onManageTags}
          >
            Manage
          </Button>
        </div>
        {tags.length === 0 ? (
          <p className="m-0 px-1 text-xs text-muted-foreground">
            No tags yet. Add tags in a file&apos;s details.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {tags.map((tag) => {
              const id = `vault-tag-filter-${tag.id}`;
              const checked = selectedTags.some(
                (selected) =>
                  selected.toLocaleLowerCase() ===
                  tag.name.toLocaleLowerCase(),
              );
              return (
                <li key={tag.id}>
                  <div
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors',
                      checked ? 'bg-muted' : 'hover:bg-muted/60',
                    )}
                  >
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={() => onToggleTag(tag.name)}
                      aria-label={`Filter by tag ${tag.name}`}
                      title={`Filter by tag ${tag.name}`}
                    />
                    <label
                      htmlFor={id}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                    >
                      <span className="min-w-0 flex-1 truncate text-foreground">
                        {tag.name}
                      </span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {tag.fileCount}
                      </span>
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
