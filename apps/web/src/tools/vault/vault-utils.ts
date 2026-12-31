import type { VaultFile, VaultFolder } from '@supertools/shared';

export const MAX_VAULT_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_VAULT_TAGS = 20;
export const MAX_VAULT_TAG_LENGTH = 32;

export type VaultFileCategory =
  | 'image'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'text'
  | 'archive'
  | 'audio'
  | 'video'
  | 'other';

export type VaultSortKey =
  | 'name'
  | 'type'
  | 'size'
  | 'created'
  | 'modified';

export type VaultSortDirection = 'asc' | 'desc';

export const VAULT_CATEGORY_OPTIONS: {
  value: VaultFileCategory;
  label: string;
}[] = [
  { value: 'image', label: 'Images' },
  { value: 'pdf', label: 'PDF' },
  { value: 'document', label: 'Documents' },
  { value: 'spreadsheet', label: 'Spreadsheets' },
  { value: 'presentation', label: 'Presentations' },
  { value: 'text', label: 'Text' },
  { value: 'archive', label: 'Archives' },
  { value: 'audio', label: 'Audio' },
  { value: 'video', label: 'Video' },
  { value: 'other', label: 'Other' },
];

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function formatVaultFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatVaultDateTime(value: string | null): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export function vaultFileCategory(file: VaultFile): VaultFileCategory {
  const mime = file.mimeType.toLowerCase();
  const ext = file.extension.toLowerCase();
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    ['doc', 'docx', 'odt', 'rtf'].includes(ext)
  ) {
    return 'document';
  }
  if (
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    ['xls', 'xlsx', 'ods'].includes(ext)
  ) {
    return 'spreadsheet';
  }
  if (
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint' ||
    ['ppt', 'pptx', 'odp'].includes(ext)
  ) {
    return 'presentation';
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    ['txt', 'md', 'csv', 'json', 'xml', 'log'].includes(ext)
  ) {
    return 'text';
  }
  if (
    mime.includes('zip') ||
    mime.includes('compressed') ||
    mime.includes('tar') ||
    mime.includes('rar') ||
    ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext)
  ) {
    return 'archive';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'flac', 'm4a', 'ogg'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) {
    return 'video';
  }
  return 'other';
}

export function vaultCategoryLabel(category: VaultFileCategory): string {
  return (
    VAULT_CATEGORY_OPTIONS.find((option) => option.value === category)?.label ??
    'Other'
  );
}

export function vaultCategoryBadgeClass(category: VaultFileCategory): string {
  if (category === 'image') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (category === 'pdf') {
    return 'border-destructive/25 bg-destructive/10 text-destructive';
  }
  if (category === 'spreadsheet') {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (category === 'presentation') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  return 'border-border bg-muted text-muted-foreground';
}

export function isPreviewableVaultFile(file: VaultFile): boolean {
  const mime = file.mimeType.toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp' ||
    mime === 'image/gif' ||
    mime === 'image/bmp' ||
    mime === 'image/avif' ||
    mime === 'text/plain' ||
    mime === 'text/markdown' ||
    mime === 'text/csv' ||
    mime === 'application/json'
  );
}

export function vaultFileContentUrl(file: VaultFile): string {
  return `/api/tools/vault/files/${encodeURIComponent(file.id)}/content`;
}

export function vaultFilePreviewUrl(file: VaultFile): string {
  return `/api/tools/vault/files/${encodeURIComponent(file.id)}/preview?v=${encodeURIComponent(file.updatedAt)}`;
}

export function folderPath(
  folders: readonly VaultFolder[],
  folderId: string | null,
): string {
  if (!folderId) {
    return '';
  }
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(folderId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return parts.join(' > ');
}

export function collectDescendantFolderIds(
  folders: readonly VaultFolder[],
  folderId: string,
): Set<string> {
  const ids = new Set<string>([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (
        folder.parentId &&
        ids.has(folder.parentId) &&
        !ids.has(folder.id)
      ) {
        ids.add(folder.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function folderOptions(
  folders: readonly VaultFolder[],
  options?: { excludeIds?: Set<string> },
): { value: string; label: string }[] {
  const exclude = options?.excludeIds ?? new Set<string>();
  return folders
    .filter((folder) => !exclude.has(folder.id))
    .map((folder) => ({
      value: folder.id,
      label: folderPath(folders, folder.id),
    }))
    .sort((left, right) =>
      left.label.localeCompare(right.label, undefined, { sensitivity: 'base' }),
    );
}

export interface VaultFilters {
  search: string;
  folder: string;
  category: string;
  tags: string[];
  favoriteOnly?: boolean;
}

export function filterVaultFiles(
  files: readonly VaultFile[],
  filters: VaultFilters,
): VaultFile[] {
  const query = filters.search.trim().toLocaleLowerCase();
  const tagKeys = filters.tags.map((tag) => tag.toLocaleLowerCase());
  return files.filter((file) => {
    if (filters.folder !== 'all' && file.folderId !== filters.folder) {
      return false;
    }
    if (
      filters.category !== 'all' &&
      vaultFileCategory(file) !== filters.category
    ) {
      return false;
    }
    if (filters.favoriteOnly && !file.favorite) {
      return false;
    }
    if (tagKeys.length > 0) {
      const fileTags = file.tags.map((tag) => tag.toLocaleLowerCase());
      if (!tagKeys.every((tag) => fileTags.includes(tag))) {
        return false;
      }
    }
    if (query.length > 0) {
      const haystack = [
        file.originalName,
        file.mimeType,
        file.extension,
        file.folderName ?? '',
        file.notes ?? '',
        ...file.tags,
      ]
        .join('\n')
        .toLocaleLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

export function sortVaultFiles(
  files: readonly VaultFile[],
  key: VaultSortKey,
  direction: VaultSortDirection,
): VaultFile[] {
  const multiplier = direction === 'asc' ? 1 : -1;
  return [...files].sort((left, right) => {
    if (left.favorite !== right.favorite) {
      return left.favorite ? -1 : 1;
    }
    let comparison = 0;
    if (key === 'name') {
      comparison = left.originalName.localeCompare(right.originalName, undefined, {
        sensitivity: 'base',
      });
    } else if (key === 'type') {
      comparison = vaultCategoryLabel(vaultFileCategory(left)).localeCompare(
        vaultCategoryLabel(vaultFileCategory(right)),
      );
      if (comparison === 0) {
        comparison = left.extension.localeCompare(right.extension);
      }
    } else if (key === 'size') {
      comparison = left.size - right.size;
    } else if (key === 'created') {
      comparison = left.createdAt.localeCompare(right.createdAt);
    } else {
      comparison = left.lastModifiedAt.localeCompare(right.lastModifiedAt);
    }
    if (comparison !== 0) {
      return comparison * multiplier;
    }
    return left.originalName.localeCompare(right.originalName, undefined, {
      sensitivity: 'base',
    });
  });
}
