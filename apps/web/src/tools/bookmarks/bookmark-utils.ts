import type { Bookmark, BookmarkLoginType } from '@supertools/shared';

export const BOOKMARK_TYPE_TOOL_ID = 'bookmark-type-tool';
export const BOOKMARK_TYPE_CONFLUENCE_ID = 'bookmark-type-confluence';
export const BOOKMARK_TYPE_WEBSITE_ID = 'bookmark-type-website';

export const BOOKMARK_LOGIN_TYPE_OPTIONS: {
  value: BookmarkLoginType;
  label: string;
}[] = [
  { value: 'ms_sso', label: 'MS SSO' },
  { value: 'freeipa', label: 'FreeIPA' },
  { value: 'normal_login', label: 'Normal Login' },
];

export function isBookmarkLoginType(value: unknown): value is BookmarkLoginType {
  return BOOKMARK_LOGIN_TYPE_OPTIONS.some((option) => option.value === value);
}

export function bookmarkLoginTypeLabel(value: BookmarkLoginType): string {
  return (
    BOOKMARK_LOGIN_TYPE_OPTIONS.find((option) => option.value === value)
      ?.label ?? value
  );
}

export interface BookmarkFilters {
  search: string;
  type: string;
  categoryId: string;
  tag: string;
  favoriteOnly: boolean;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to execCommand when the async clipboard API is blocked.
    }
  }
  if (typeof document === 'undefined' || typeof document.body === 'undefined') {
    throw new Error('Unable to copy URL to the clipboard.');
  }
  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  let copied = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    copied = document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
    previousFocus?.focus({ preventScroll: true });
  }
  if (!copied) {
    throw new Error('Unable to copy URL to the clipboard.');
  }
}

export function bookmarkTypeBadgeClass(typeId: string): string {
  if (typeId === BOOKMARK_TYPE_TOOL_ID) {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (typeId === BOOKMARK_TYPE_CONFLUENCE_ID) {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  return 'border-border bg-muted text-muted-foreground';
}

export function validateBookmarkUrl(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0) {
    return 'Bookmark URL is required.';
  }
  if (value.length > 2048) {
    return 'Bookmark URL must be 2,048 characters or fewer.';
  }
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.hostname.length === 0
    ) {
      return 'Bookmark URL must be a valid http:// or https:// address.';
    }
  } catch {
    return 'Bookmark URL must be a valid http:// or https:// address.';
  }
  return null;
}

export function bookmarkFaviconUrl(bookmark: Bookmark): string | null {
  try {
    const parsed = new URL(bookmark.url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.hostname.length === 0) {
      return null;
    }
    return `/api/tools/bookmarks/favicon?url=${encodeURIComponent(parsed.origin)}`;
  } catch {
    return null;
  }
}

export function sortBookmarks(bookmarks: readonly Bookmark[]): Bookmark[] {
  return [...bookmarks].sort((left, right) => {
    if (left.favorite !== right.favorite) {
      return left.favorite ? -1 : 1;
    }
    const titleOrder = left.title.localeCompare(right.title, undefined, {
      sensitivity: 'base',
    });
    if (titleOrder !== 0) {
      return titleOrder;
    }
    return right.createdAt.localeCompare(left.createdAt);
  });
}

export function collectTags(bookmarks: readonly Bookmark[]): string[] {
  const tags = new Map<string, string>();
  for (const bookmark of bookmarks) {
    for (const tag of bookmark.tags) {
      const key = tag.toLocaleLowerCase();
      if (!tags.has(key)) {
        tags.set(key, tag);
      }
    }
  }
  return [...tags.values()].sort((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: 'base' }),
  );
}

export function filterBookmarks(
  bookmarks: readonly Bookmark[],
  filters: BookmarkFilters,
): Bookmark[] {
  const query = filters.search.trim().toLocaleLowerCase();
  const tagFilter = filters.tag.toLocaleLowerCase();
  return sortBookmarks(
    bookmarks.filter((bookmark) => {
      if (filters.type !== 'all' && bookmark.typeId !== filters.type) {
        return false;
      }
      if (
        filters.categoryId !== 'all' &&
        bookmark.categoryId !== filters.categoryId
      ) {
        return false;
      }
      if (
        filters.tag !== 'all' &&
        !bookmark.tags.some((tag) => tag.toLocaleLowerCase() === tagFilter)
      ) {
        return false;
      }
      if (filters.favoriteOnly && !bookmark.favorite) {
        return false;
      }
      if (query.length > 0) {
        const haystack = [
          bookmark.title,
          bookmark.url,
          bookmark.categoryName,
          ...bookmark.tags,
        ]
          .join('\n')
          .toLocaleLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    }),
  );
}
