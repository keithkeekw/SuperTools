import type { VaultFile } from '@supertools/shared';
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  DownloadIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  PresentationIcon,
  SearchXIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatVaultDateTime,
  formatVaultFileSize,
  vaultCategoryBadgeClass,
  vaultCategoryLabel,
  vaultFileCategory,
  vaultFileContentUrl,
  type VaultSortDirection,
  type VaultSortKey,
} from './vault-utils';

function categoryIcon(category: ReturnType<typeof vaultFileCategory>) {
  if (category === 'image') {
    return FileImageIcon;
  }
  if (category === 'spreadsheet') {
    return FileSpreadsheetIcon;
  }
  if (category === 'presentation') {
    return PresentationIcon;
  }
  if (category === 'archive') {
    return FileArchiveIcon;
  }
  if (category === 'audio') {
    return FileAudioIcon;
  }
  if (category === 'video') {
    return FileVideoIcon;
  }
  if (
    category === 'pdf' ||
    category === 'document' ||
    category === 'text'
  ) {
    return FileTextIcon;
  }
  return FileIcon;
}

function SortHeader({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
}: {
  label: string;
  sortKey: VaultSortKey;
  activeKey: VaultSortKey;
  direction: VaultSortDirection;
  onSort: (key: VaultSortKey) => void;
}) {
  const active = activeKey === sortKey;
  const Icon = !active
    ? ArrowUpDownIcon
    : direction === 'asc'
      ? ArrowUpIcon
      : ArrowDownIcon;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      title={`Sort by ${label}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-sm text-sm font-semibold transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'text-foreground' : 'text-foreground/80',
      )}
    >
      {label}
      <Icon
        className={cn('size-3.5', active ? 'opacity-100' : 'opacity-50')}
        aria-hidden="true"
      />
    </button>
  );
}

interface VaultFileTableProps {
  files: VaultFile[];
  selectedIds: Set<string>;
  sortKey: VaultSortKey;
  sortDirection: VaultSortDirection;
  onSort: (key: VaultSortKey) => void;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onOpenFile: (file: VaultFile) => void;
  onToggleFavorite: (file: VaultFile) => void;
  onDeleteFile: (file: VaultFile) => void;
  hasAnyFiles: boolean;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onUpload: () => void;
}

export function VaultFileTable({
  files,
  selectedIds,
  sortKey,
  sortDirection,
  onSort,
  onToggleSelect,
  onToggleSelectAll,
  onOpenFile,
  onToggleFavorite,
  onDeleteFile,
  hasAnyFiles,
  hasActiveFilters,
  onClearFilters,
  onUpload,
}: VaultFileTableProps) {
  const allSelected =
    files.length > 0 && files.every((file) => selectedIds.has(file.id));

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={(checked) =>
                    onToggleSelectAll(Boolean(checked))
                  }
                  aria-label="Select all visible files"
                  title="Select or deselect all visible files"
                />
              </TableHead>
              <TableHead className="min-w-64">
                <SortHeader
                  label="Name"
                  sortKey="name"
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={onSort}
                />
              </TableHead>
              <TableHead>
                <SortHeader
                  label="Type"
                  sortKey="type"
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={onSort}
                />
              </TableHead>
              <TableHead>
                <SortHeader
                  label="Size"
                  sortKey="size"
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={onSort}
                />
              </TableHead>
              <TableHead>
                <SortHeader
                  label="Created Date"
                  sortKey="created"
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={onSort}
                />
              </TableHead>
              <TableHead>
                <SortHeader
                  label="Last Modified"
                  sortKey="modified"
                  activeKey={sortKey}
                  direction={sortDirection}
                  onSort={onSort}
                />
              </TableHead>
              <TableHead>
                <span className="text-sm font-semibold text-foreground">
                  Tags
                </span>
              </TableHead>
              <TableHead className="text-right">
                <span className="text-sm font-semibold text-foreground">
                  Actions
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {files.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={8}
                  className="py-14 text-center whitespace-normal"
                >
                  {hasAnyFiles ? (
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                      <SearchXIcon
                        className="size-9 text-muted-foreground"
                        strokeWidth={1.5}
                      />
                      <p className="m-0 text-base font-semibold text-foreground">
                        No Files Found
                      </p>
                      <p className="m-0 text-sm text-muted-foreground">
                        Try adjusting your search, folder, type, or tag filters.
                      </p>
                      {hasActiveFilters && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          title="Clear search and all Vault filters"
                          onClick={onClearFilters}
                        >
                          Clear Filters
                        </Button>
                      )}
                    </div>
                  ) : (
                    <Empty className="border-0 py-0">
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <FileIcon aria-hidden="true" />
                        </EmptyMedia>
                        <EmptyTitle>No Files Yet</EmptyTitle>
                        <EmptyDescription>
                          Upload your first file to store it locally with
                          automatic metadata, folders, and tags.
                        </EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button
                          type="button"
                          size="sm"
                          title="Upload files to Vault"
                          onClick={onUpload}
                        >
                          <UploadIcon data-icon="inline-start" />
                          Upload Files
                        </Button>
                      </EmptyContent>
                    </Empty>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              files.map((file) => {
                const category = vaultFileCategory(file);
                const CategoryIcon = categoryIcon(category);
                const selected = selectedIds.has(file.id);
                return (
                  <TableRow
                    key={file.id}
                    data-state={selected ? 'selected' : undefined}
                    className="cursor-pointer"
                    onClick={(event) => {
                      const target = event.target;
                      if (
                        target instanceof Element &&
                        target.closest(
                          'a, button, input, [role="checkbox"], [data-slot="checkbox"]',
                        )
                      ) {
                        return;
                      }
                      onOpenFile(file);
                    }}
                  >
                    <TableCell>
                      <Checkbox
                        checked={selected}
                        onCheckedChange={() => onToggleSelect(file.id)}
                        aria-label={`Select ${file.originalName}`}
                        title={`Select ${file.originalName}`}
                      />
                    </TableCell>
                    <TableCell className="min-w-64 max-w-md whitespace-normal">
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <CategoryIcon
                            className="size-4"
                            aria-hidden="true"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onOpenFile(file)}
                            title={`View details for ${file.originalName}`}
                            className="block max-w-full truncate rounded-sm text-left text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {file.originalName}
                          </button>
                          <span
                            className="block truncate text-xs text-muted-foreground"
                            title={file.folderName ?? 'All Files'}
                          >
                            {file.folderName ?? 'All Files'}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col items-start gap-0.5">
                        <Badge
                          variant="outline"
                          className={vaultCategoryBadgeClass(category)}
                          title={file.mimeType}
                        >
                          {vaultCategoryLabel(category)}
                        </Badge>
                        <span
                          className="max-w-40 truncate text-[11px] text-muted-foreground"
                          title={file.mimeType}
                        >
                          {file.extension
                            ? `.${file.extension.toUpperCase()}`
                            : file.mimeType}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground tabular-nums">
                      {formatVaultFileSize(file.size)}
                    </TableCell>
                    <TableCell
                      className="whitespace-nowrap text-sm text-muted-foreground"
                      title={file.createdAt}
                    >
                      {formatVaultDateTime(file.createdAt)}
                    </TableCell>
                    <TableCell
                      className="whitespace-nowrap text-sm text-muted-foreground"
                      title={file.lastModifiedAt}
                    >
                      {formatVaultDateTime(file.lastModifiedAt)}
                    </TableCell>
                    <TableCell className="max-w-56 whitespace-normal">
                      {file.tags.length === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {file.tags.map((tag) => (
                            <Badge
                              key={tag}
                              variant="secondary"
                              className="h-5"
                              title={tag}
                            >
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={
                            file.favorite
                              ? `Remove ${file.originalName} from favorites`
                              : `Add ${file.originalName} to favorites`
                          }
                          aria-pressed={file.favorite}
                          title={
                            file.favorite
                              ? 'Remove from Favorites'
                              : 'Add to Favorites'
                          }
                          onClick={() => onToggleFavorite(file)}
                          className={cn(
                            'text-muted-foreground',
                            file.favorite &&
                              'text-warning hover:text-warning',
                          )}
                        >
                          <StarIcon
                            className={
                              file.favorite ? 'fill-current' : undefined
                            }
                          />
                        </Button>
                        <a
                          href={vaultFileContentUrl(file)}
                          download={file.originalName}
                          aria-label={`Download ${file.originalName}`}
                          title="Download File"
                          className={cn(
                            buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
                          )}
                        >
                          <DownloadIcon />
                        </a>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${file.originalName}`}
                          title="Delete File"
                          onClick={() => onDeleteFile(file)}
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2Icon />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
