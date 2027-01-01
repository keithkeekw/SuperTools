import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  UpdateVaultFileRequest,
  VaultFile,
  VaultFolder,
} from '@supertools/shared';
import { useSearchParams } from 'react-router-dom';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  FolderPlusIcon,
  SearchIcon,
  StarIcon,
  TagIcon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useRegisterScreenCommands } from '@/commands/command-context';
import {
  VaultBulkDeleteDialog,
  VaultBulkMoveDialog,
  VaultBulkTagDialog,
  VaultFileDeleteDialog,
  VaultFolderDeleteDialog,
} from './VaultDialogs';
import { VaultFileTable } from './VaultFileTable';
import { VaultFileDialog } from './VaultFileDialog';
import { VaultFolderDialog, type VaultFolderFormValues } from './VaultFolderDialog';
import { VaultSidebar } from './VaultSidebar';
import { VaultTagManageDialog } from './VaultTagManageDialog';
import { useVault } from './useVault';
import {
  MAX_VAULT_FILE_BYTES,
  VAULT_CATEGORY_OPTIONS,
  collectDescendantFolderIds,
  errorMessage,
  fileToBase64,
  filterVaultFiles,
  folderPath,
  sortVaultFiles,
  type VaultSortDirection,
  type VaultSortKey,
} from './vault-utils';

export default function VaultTool() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    files,
    folders,
    tags,
    status,
    error,
    reload,
    addFile,
    editFile,
    removeFile,
    addFolder,
    editFolder,
    removeFolder,
    editTag,
    removeTag,
  } = useVault();

  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [sortKey, setSortKey] = useState<VaultSortKey>('name');
  const [sortDirection, setSortDirection] =
    useState<VaultSortDirection>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [fileDialog, setFileDialog] = useState<{
    open: boolean;
    file: VaultFile | null;
  }>({ open: false, file: null });
  const [folderDialog, setFolderDialog] = useState<{
    open: boolean;
    folder: VaultFolder | null;
    defaultParentId: string | null;
  }>({ open: false, folder: null, defaultParentId: null });
  const [deleteFileTarget, setDeleteFileTarget] = useState<VaultFile | null>(
    null,
  );
  const [deleteFolderTarget, setDeleteFolderTarget] =
    useState<VaultFolder | null>(null);
  const [manageTagsOpen, setManageTagsOpen] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    name: string;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [actionError]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    if (status !== 'ready') {
      return;
    }
    const requestedFileId = searchParams.get('file');
    if (!requestedFileId) {
      return;
    }
    const requestedFile = files.find((file) => file.id === requestedFileId);
    if (requestedFile) {
      setFileDialog({ open: true, file: requestedFile });
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('file');
    setSearchParams(nextParams, { replace: true });
  }, [status, files, searchParams, setSearchParams]);

  useEffect(() => {
    if (status !== 'ready') {
      return;
    }
    if (
      folderFilter !== 'all' &&
      !folders.some((folder) => folder.id === folderFilter)
    ) {
      setFolderFilter('all');
    }
  }, [folders, folderFilter, status]);

  useEffect(() => {
    if (status !== 'ready') {
      return;
    }
    setSelectedTags((current) => {
      const next = current.filter((selected) =>
        tags.some(
          (tag) =>
            tag.name.toLocaleLowerCase() === selected.toLocaleLowerCase(),
        ),
      );
      return next.length === current.length ? current : next;
    });
  }, [tags, status]);

  useEffect(() => {
    setSelectedIds((current) => {
      const validIds = new Set(files.map((file) => file.id));
      const next = new Set(
        [...current].filter((id) => validIds.has(id)),
      );
      return next.size === current.size ? current : next;
    });
  }, [files]);

  const visibleFiles = useMemo(
    () =>
      sortVaultFiles(
        filterVaultFiles(files, {
          search,
          folder: folderFilter,
          category: categoryFilter,
          tags: selectedTags,
          favoriteOnly,
        }),
        sortKey,
        sortDirection,
      ),
    [
      files,
      search,
      folderFilter,
      categoryFilter,
      selectedTags,
      favoriteOnly,
      sortKey,
      sortDirection,
    ],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    folderFilter !== 'all' ||
    categoryFilter !== 'all' ||
    selectedTags.length > 0 ||
    favoriteOnly;

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'All Types' },
      ...VAULT_CATEGORY_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
      })),
    ],
    [],
  );
  const tagSuggestions = useMemo(() => tags.map((tag) => tag.name), [tags]);
  const uploadFolderId = folderFilter !== 'all' ? folderFilter : null;
  const uploadFolderLabel =
    uploadFolderId === null
      ? 'All Files'
      : folderPath(folders, uploadFolderId) || 'All Files';

  useRegisterScreenCommands(
    'vault',
    useMemo(
      () => [
        {
          id: 'vault-upload-files',
          group: 'Vault',
          label: 'Upload Files',
          description: 'Choose files to upload to Vault',
          icon: UploadIcon,
          keywords: ['add', 'file', 'import', 'upload'],
          run: () => {
            if (!uploading) {
              fileInputRef.current?.click();
            }
          },
        },
        {
          id: 'vault-new-folder',
          group: 'Vault',
          label: 'New Folder',
          description: 'Create a folder in Vault',
          icon: FolderPlusIcon,
          keywords: ['create', 'folder', 'directory'],
          run: () =>
            setFolderDialog({
              open: true,
              folder: null,
              defaultParentId:
                folderFilter !== 'all' ? folderFilter : null,
            }),
        },
        {
          id: 'vault-manage-tags',
          group: 'Vault',
          label: 'Manage Tags',
          description: 'Rename or delete Vault tags',
          icon: TagIcon,
          keywords: ['tags', 'labels'],
          run: () => setManageTagsOpen(true),
        },
      ],
      [uploading, folderFilter],
    ),
  );

  function clearFilters() {
    setSearch('');
    setFolderFilter('all');
    setCategoryFilter('all');
    setSelectedTags([]);
    setFavoriteOnly(false);
    setSelectedIds(new Set());
  }

  function handleSort(key: VaultSortKey) {
    if (sortKey === key) {
      setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDirection(key === 'name' || key === 'type' ? 'asc' : 'desc');
  }

  function openUploadPicker() {
    if (!uploading) {
      fileInputRef.current?.click();
    }
  }

  async function handleUploadFiles(fileList: File[]) {
    if (uploading || fileList.length === 0) {
      return;
    }
    setActionError(null);
    setSuccess(null);
    setUploading(true);
    const errors: string[] = [];
    let uploaded = 0;
    for (let index = 0; index < fileList.length; index += 1) {
      const file = fileList[index];
      if (!file) {
        continue;
      }
      setUploadProgress({
        current: index + 1,
        total: fileList.length,
        name: file.name,
      });
      if (file.size === 0) {
        errors.push(`${file.name}: File is empty.`);
        continue;
      }
      if (file.size > MAX_VAULT_FILE_BYTES) {
        errors.push(
          `${file.name}: Files must be ${MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB or smaller.`,
        );
        continue;
      }
      try {
        const dataBase64 = await fileToBase64(file);
        const lastModified = new Date(
          Number.isFinite(file.lastModified) ? file.lastModified : Date.now(),
        ).toISOString();
        await addFile({
          name: file.name,
          mimeType: file.type,
          lastModified,
          folderId: uploadFolderId,
          tags: [],
          dataBase64,
        });
        uploaded += 1;
      } catch (uploadError) {
        errors.push(`${file.name}: ${errorMessage(uploadError)}`);
      }
    }
    setUploading(false);
    setUploadProgress(null);
    if (uploaded > 0) {
      setSuccess(
        `Uploaded ${uploaded} ${uploaded === 1 ? 'file' : 'files'} to ${uploadFolderLabel}.`,
      );
    }
    if (errors.length > 0) {
      setActionError(errors.join('\n'));
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleSelectAll(checked: boolean) {
    setSelectedIds((current) => {
      if (!checked) {
        return new Set();
      }
      return new Set([...current, ...visibleFiles.map((file) => file.id)]);
    });
  }

  function openNewFolder() {
    setActionError(null);
    setFolderDialog({
      open: true,
      folder: null,
      defaultParentId: folderFilter !== 'all' ? folderFilter : null,
    });
  }

  function openFileDetails(file: VaultFile) {
    setActionError(null);
    setFileDialog({ open: true, file });
  }

  async function handleFolderSubmit(
    values: VaultFolderFormValues,
    folder: VaultFolder | null,
  ) {
    setActionError(null);
    setSuccess(null);
    if (folder) {
      await editFolder(folder.id, values);
      setSuccess('Folder updated.');
    } else {
      const created = await addFolder(values);
      setFolderFilter(created.id);
      setSelectedIds(new Set());
      setSuccess('Folder created.');
    }
  }

  async function handleFileSubmit(
    file: VaultFile,
    values: UpdateVaultFileRequest,
  ) {
    setActionError(null);
    setSuccess(null);
    await editFile(file.id, values);
    setSuccess('File details saved.');
  }

  async function handleDeleteFolder(folder: VaultFolder) {
    const removedIds = collectDescendantFolderIds(folders, folder.id);
    await removeFolder(folder.id);
    if (removedIds.has(folderFilter)) {
      setFolderFilter('all');
    }
    setSelectedIds(new Set());
    setSuccess('Folder deleted. Files inside are now under All Files.');
  }

  async function handleToggleFavorite(file: VaultFile) {
    setActionError(null);
    try {
      await editFile(file.id, { favorite: !file.favorite });
    } catch (toggleError) {
      setActionError(errorMessage(toggleError));
    }
  }

  async function handleDeleteFile(file: VaultFile) {
    setActionError(null);
    setSuccess(null);
    await removeFile(file.id);
    setSuccess(`Deleted ${file.originalName}.`);
  }

  async function runBulk(
    operation: (id: string) => Promise<void>,
    successMessage: (count: number) => string,
  ) {
    const ids = [...selectedIds];
    const succeeded: string[] = [];
    const errors: string[] = [];
    for (const id of ids) {
      try {
        await operation(id);
        succeeded.push(id);
      } catch (bulkError) {
        errors.push(errorMessage(bulkError));
      }
    }
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of succeeded) {
        next.delete(id);
      }
      return next;
    });
    if (succeeded.length > 0) {
      setSuccess(successMessage(succeeded.length));
    }
    if (errors.length > 0) {
      const message =
        succeeded.length > 0
          ? `${succeeded.length} of ${ids.length} files updated. ${errors[0]}`
          : errors[0] ?? 'Unable to update selected files.';
      setActionError(message);
      throw new Error(message);
    }
  }

  async function handleBulkMove(folderId: string | null) {
    setActionError(null);
    setSuccess(null);
    await runBulk(
      async (id) => {
        await editFile(id, { folderId });
      },
      (count) =>
        `Moved ${count} ${count === 1 ? 'file' : 'files'} to ${
          folderId === null
            ? 'All Files'
            : folderPath(folders, folderId) || 'folder'
        }.`,
    );
  }

  async function handleBulkAddTags(newTags: string[]) {
    setActionError(null);
    setSuccess(null);
    await runBulk(
      async (id) => {
        const file = files.find((item) => item.id === id);
        if (!file) {
          return;
        }
        const merged = [...file.tags];
        for (const tag of newTags) {
          if (
            !merged.some(
              (existing) =>
                existing.toLocaleLowerCase() === tag.toLocaleLowerCase(),
            )
          ) {
            merged.push(tag);
          }
        }
        await editFile(id, { tags: merged });
      },
      (count) =>
        `Added tags to ${count} ${count === 1 ? 'file' : 'files'}.`,
    );
  }

  async function handleBulkDelete() {
    setActionError(null);
    setSuccess(null);
    await runBulk(
      async (id) => {
        await removeFile(id);
      },
      (count) => `Deleted ${count} ${count === 1 ? 'file' : 'files'}.`,
    );
  }

  async function handleRenameTag(id: string, name: string) {
    const oldTag = tags.find((tag) => tag.id === id);
    const updated = await editTag(id, name);
    if (oldTag) {
      setSelectedTags((current) =>
        current.map((tag) =>
          tag.toLocaleLowerCase() === oldTag.name.toLocaleLowerCase()
            ? updated.name
            : tag,
        ),
      );
    }
    setSuccess('Tag renamed.');
  }

  async function handleDeleteTag(id: string) {
    const oldTag = tags.find((tag) => tag.id === id);
    await removeTag(id);
    if (oldTag) {
      setSelectedTags((current) =>
        current.filter(
          (tag) =>
            tag.toLocaleLowerCase() !== oldTag.name.toLocaleLowerCase(),
        ),
      );
    }
    setSuccess('Tag deleted. Files were not deleted.');
  }

  function toggleTagFilter(tagName: string) {
    setSelectedIds(new Set());
    setSelectedTags((current) => {
      const exists = current.some(
        (tag) => tag.toLocaleLowerCase() === tagName.toLocaleLowerCase(),
      );
      if (exists) {
        return current.filter(
          (tag) => tag.toLocaleLowerCase() !== tagName.toLocaleLowerCase(),
        );
      }
      return [...current, tagName];
    });
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            Vault
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Store files locally with automatic metadata extraction, folders,
            and tags.
          </p>
        </div>
        <Button
          type="button"
          title="Upload files to Vault"
          disabled={status === 'loading' || uploading}
          onClick={openUploadPicker}
        >
          <UploadIcon data-icon="inline-start" />
          {uploading ? 'Uploading…' : 'Upload Files'}
        </Button>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const nextFiles = event.target.files
            ? Array.from(event.target.files)
            : [];
          event.target.value = '';
          if (nextFiles.length > 0) {
            void handleUploadFiles(nextFiles);
          }
        }}
      />

      {status === 'loading' ? (
        <div role="status" className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <span className="sr-only">Loading Vault…</span>
          <Skeleton className="h-80 w-full rounded-2xl" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-12 w-full rounded-2xl" />
            {[0, 1, 2, 3, 4].map((row) => (
              <Skeleton key={row} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Vault</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load Vault.'}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          {actionError && (
            <Alert
              variant="destructive"
              className="mb-4 border-destructive/30 bg-destructive/5"
            >
              <CircleAlertIcon />
              <AlertTitle>Vault Action Failed</AlertTitle>
              <AlertDescription className="whitespace-pre-line">
                {actionError}
              </AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  title="Dismiss error"
                  onClick={() => setActionError(null)}
                  className="border-destructive/30 text-destructive hover:bg-destructive/10"
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          {success && (
            <Alert className="mb-4 border-success/30 bg-success/10 text-success">
              <CircleCheckIcon />
              <AlertTitle>Vault Updated</AlertTitle>
              <AlertDescription className="text-success/90">
                {success}
              </AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  title="Dismiss message"
                  onClick={() => setSuccess(null)}
                  className="border-success/30 text-success hover:bg-success/10"
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <VaultSidebar
              folders={folders}
              tags={tags}
              files={files}
              selectedFolder={folderFilter}
              selectedTags={selectedTags}
              onSelectFolder={(folder) => {
                setFolderFilter(folder);
                setSelectedIds(new Set());
              }}
              onToggleTag={toggleTagFilter}
              onNewFolder={openNewFolder}
              onEditFolder={(folder) => {
                setActionError(null);
                setFolderDialog({
                  open: true,
                  folder,
                  defaultParentId: null,
                });
              }}
              onDeleteFolder={(folder) => setDeleteFolderTarget(folder)}
              onManageTags={() => setManageTagsOpen(true)}
            />

            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                    if (!uploading) {
                      setDragActive(true);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node | null,
                      )
                    ) {
                      setDragActive(false);
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragActive(false);
                    if (uploading) {
                      return;
                    }
                    const dropped = Array.from(event.dataTransfer.files);
                    if (dropped.length > 0) {
                      void handleUploadFiles(dropped);
                    }
                  }}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-3 py-3 transition-colors',
                    dragActive && 'border-primary bg-primary/5',
                    uploading && 'opacity-75',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <UploadIcon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className="m-0 truncate text-sm font-medium text-foreground"
                        title={
                          uploadProgress
                            ? uploadProgress.name
                            : 'Drag and drop files here'
                        }
                      >
                        {uploading && uploadProgress
                          ? `Uploading ${uploadProgress.current} of ${uploadProgress.total}: ${uploadProgress.name}`
                          : 'Drag and drop files here'}
                      </p>
                      <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                        Uploads go to {uploadFolderLabel}. Files can be up to{' '}
                        {MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB; metadata is
                        extracted automatically.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploading}
                    title="Choose one or more files to upload"
                    onClick={openUploadPicker}
                  >
                    <UploadIcon data-icon="inline-start" />
                    {uploading ? 'Uploading…' : 'Choose Files'}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-56 flex-1">
                    <SearchIcon
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="text"
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setSelectedIds(new Set());
                      }}
                      placeholder="Search files by name, type, folder, or tag..."
                      aria-label="Search Vault files"
                      title="Search files by name, type, folder, or tag"
                      className="h-9 pl-8"
                    />
                  </div>

                  <Select
                    items={categoryOptions}
                    value={categoryFilter}
                    onValueChange={(value) => {
                      if (typeof value === 'string') {
                        setCategoryFilter(value);
                        setSelectedIds(new Set());
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label="Filter by Type"
                      title="Filter Vault files by type"
                      className="h-9 w-40"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant={favoriteOnly ? 'default' : 'outline'}
                    size="sm"
                    className="h-9"
                    aria-pressed={favoriteOnly}
                    title={
                      favoriteOnly
                        ? 'Show all Vault files'
                        : 'Show only favorite Vault files'
                    }
                    onClick={() => {
                      setFavoriteOnly((value) => !value);
                      setSelectedIds(new Set());
                    }}
                  >
                    <StarIcon
                      data-icon="inline-start"
                      className={favoriteOnly ? 'fill-current' : undefined}
                    />
                    Favorites
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="h-9"
                    title="Create a new folder"
                    onClick={openNewFolder}
                  >
                    <FolderPlusIcon data-icon="inline-start" />
                    New Folder
                  </Button>

                  {hasActiveFilters && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8"
                      title="Clear search and all Vault filters"
                      onClick={clearFilters}
                    >
                      <XIcon data-icon="inline-start" />
                      Clear Filters
                    </Button>
                  )}

                  <span className="ml-auto text-xs text-muted-foreground">
                    {hasActiveFilters
                      ? `${visibleFiles.length} of ${files.length} files`
                      : `${files.length} ${files.length === 1 ? 'file' : 'files'}`}
                  </span>
                </div>

                {selectedIds.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
                    <span className="text-sm font-medium text-foreground">
                      {selectedIds.size} selected
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      title="Move selected files to a folder"
                      onClick={() => setBulkMoveOpen(true)}
                    >
                      Move
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      title="Add tags to selected files"
                      onClick={() => setBulkTagOpen(true)}
                    >
                      Add Tags
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      title="Delete selected files"
                      onClick={() => setBulkDeleteOpen(true)}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      Delete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title="Clear file selection"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      Clear Selection
                    </Button>
                  </div>
                )}
              </div>

              <VaultFileTable
                files={visibleFiles}
                selectedIds={selectedIds}
                sortKey={sortKey}
                sortDirection={sortDirection}
                onSort={handleSort}
                onToggleSelect={toggleSelect}
                onToggleSelectAll={toggleSelectAll}
                onOpenFile={openFileDetails}
                onToggleFavorite={(file) => {
                  void handleToggleFavorite(file);
                }}
                onDeleteFile={setDeleteFileTarget}
                hasAnyFiles={files.length > 0}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearFilters}
                onUpload={openUploadPicker}
              />
            </div>
          </div>
        </>
      )}

      <VaultFileDialog
        open={fileDialog.open}
        file={fileDialog.file}
        folders={folders}
        tagSuggestions={tagSuggestions}
        onOpenChange={(open) =>
          setFileDialog((current) => ({ ...current, open }))
        }
        onSubmit={handleFileSubmit}
      />

      <VaultFolderDialog
        open={folderDialog.open}
        folder={folderDialog.folder}
        defaultParentId={folderDialog.defaultParentId}
        folders={folders}
        onOpenChange={(open) =>
          setFolderDialog((current) => ({ ...current, open }))
        }
        onSubmit={handleFolderSubmit}
      />

      <VaultFileDeleteDialog
        open={deleteFileTarget !== null}
        file={deleteFileTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteFileTarget(null);
          }
        }}
        onConfirm={handleDeleteFile}
      />

      <VaultFolderDeleteDialog
        open={deleteFolderTarget !== null}
        folder={deleteFolderTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteFolderTarget(null);
          }
        }}
        onConfirm={handleDeleteFolder}
      />

      <VaultTagManageDialog
        open={manageTagsOpen}
        tags={tags}
        onOpenChange={setManageTagsOpen}
        onRenameTag={handleRenameTag}
        onDeleteTag={handleDeleteTag}
      />

      <VaultBulkMoveDialog
        open={bulkMoveOpen}
        count={selectedIds.size}
        folders={folders}
        onOpenChange={setBulkMoveOpen}
        onConfirm={handleBulkMove}
      />

      <VaultBulkTagDialog
        open={bulkTagOpen}
        count={selectedIds.size}
        suggestions={tagSuggestions}
        onOpenChange={setBulkTagOpen}
        onConfirm={handleBulkAddTags}
      />

      <VaultBulkDeleteDialog
        open={bulkDeleteOpen}
        count={selectedIds.size}
        onOpenChange={setBulkDeleteOpen}
        onConfirm={handleBulkDelete}
      />
    </section>
  );
}
