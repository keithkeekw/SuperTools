import { useEffect, useMemo, useState } from 'react';
import type { Bookmark } from '@supertools/shared';
import {
  CircleAlertIcon,
  FolderIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  XIcon,
} from 'lucide-react';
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
import {
  BookmarkDeleteDialog,
} from './BookmarkDeleteDialog';
import { BookmarkDialog, type BookmarkFormValues } from './BookmarkDialog';
import { BookmarkTable } from './BookmarkTable';
import {
  collectTags,
  copyTextToClipboard,
  errorMessage,
  filterBookmarks,
} from './bookmark-utils';
import { ManageListsDialog } from './ManageListsDialog';
import { useBookmarks } from './useBookmarks';

export default function BookmarksTool() {
  const {
    bookmarks,
    categories,
    types,
    status,
    error,
    reload,
    addBookmark,
    editBookmark,
    removeBookmark,
    addCategory,
    removeCategory,
    addType,
    removeType,
  } = useBookmarks();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [bookmarkDialog, setBookmarkDialog] = useState<{
    open: boolean;
    bookmark: Bookmark | null;
  }>({ open: false, bookmark: null });
  const [deleteTarget, setDeleteTarget] = useState<Bookmark | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedBookmarkId, setCopiedBookmarkId] = useState<string | null>(
    null,
  );

  const tags = useMemo(() => collectTags(bookmarks), [bookmarks]);

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: 'All Types' },
      ...types.map((type) => ({
        value: type.id,
        label: type.name,
      })),
    ],
    [types],
  );

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'All Categories' },
      ...categories.map((category) => ({
        value: category.id,
        label: category.name,
      })),
    ],
    [categories],
  );

  const tagOptions = useMemo(
    () => [
      { value: 'all', label: 'All Tags' },
      ...tags.map((tag) => ({ value: tag, label: tag })),
    ],
    [tags],
  );

  useEffect(() => {
    if (!copiedBookmarkId) {
      return;
    }
    const timer = window.setTimeout(() => setCopiedBookmarkId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedBookmarkId]);

  useEffect(() => {
    if (
      status === 'ready' &&
      typeFilter !== 'all' &&
      !types.some((type) => type.id === typeFilter)
    ) {
      setTypeFilter('all');
    }
  }, [types, typeFilter, status]);

  useEffect(() => {
    if (
      status === 'ready' &&
      categoryFilter !== 'all' &&
      !categories.some((category) => category.id === categoryFilter)
    ) {
      setCategoryFilter('all');
    }
  }, [categories, categoryFilter, status]);

  useEffect(() => {
    if (
      status === 'ready' &&
      tagFilter !== 'all' &&
      !tags.some(
        (tag) => tag.toLocaleLowerCase() === tagFilter.toLocaleLowerCase(),
      )
    ) {
      setTagFilter('all');
    }
  }, [tags, tagFilter, status]);

  const visibleBookmarks = useMemo(
    () =>
      filterBookmarks(bookmarks, {
        search,
        type: typeFilter,
        categoryId: categoryFilter,
        tag: tagFilter,
        favoriteOnly,
      }),
    [bookmarks, search, typeFilter, categoryFilter, tagFilter, favoriteOnly],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    tagFilter !== 'all' ||
    favoriteOnly;

  function clearFilters() {
    setSearch('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setTagFilter('all');
    setFavoriteOnly(false);
  }

  function openAddBookmark() {
    setActionError(null);
    setBookmarkDialog({ open: true, bookmark: null });
  }

  function openEditBookmark(bookmark: Bookmark) {
    setActionError(null);
    setBookmarkDialog({ open: true, bookmark });
  }

  async function handleBookmarkSubmit(
    values: BookmarkFormValues,
    bookmark: Bookmark | null,
  ) {
    if (bookmark) {
      await editBookmark(bookmark.id, values);
    } else {
      await addBookmark(values);
    }
  }

  async function handleDeleteConfirm(bookmark: Bookmark) {
    await removeBookmark(bookmark.id);
  }

  async function handleToggleFavorite(bookmark: Bookmark) {
    setActionError(null);
    try {
      await editBookmark(bookmark.id, { favorite: !bookmark.favorite });
    } catch (toggleError) {
      setActionError(errorMessage(toggleError));
    }
  }

  async function handleCopyUrl(bookmark: Bookmark) {
    setActionError(null);
    try {
      await copyTextToClipboard(bookmark.url);
      setCopiedBookmarkId(bookmark.id);
    } catch (copyError) {
      setActionError(errorMessage(copyError));
    }
  }

  async function handleAddType(name: string) {
    await addType(name);
  }

  async function handleDeleteType(id: string) {
    await removeType(id);
    if (typeFilter === id) {
      setTypeFilter('all');
    }
  }

  async function handleAddCategory(name: string) {
    await addCategory(name);
  }

  async function handleDeleteCategory(id: string) {
    await removeCategory(id);
    if (categoryFilter === id) {
      setCategoryFilter('all');
    }
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            Bookmarks
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Consolidate links to tools, Confluence articles, and websites.
          </p>
        </div>
        <Button
          type="button"
          onClick={openAddBookmark}
          disabled={status === 'loading'}
          title="Create a new bookmark"
        >
          <PlusIcon data-icon="inline-start" />
          Add Bookmark
        </Button>
      </header>

      {status === 'loading' ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3"
        >
          <span className="sr-only">Loading Bookmarks…</span>
          <div className="flex gap-2">
            <Skeleton className="h-9 flex-1" />
            <Skeleton className="h-9 w-40" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-36" />
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-8 w-32" />
          </div>
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-14 w-full" />
          ))}
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Bookmarks</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load bookmarks.'}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          {actionError && (
            <Alert variant="destructive" className="mb-4">
              <CircleAlertIcon />
              <AlertTitle>Unable to Update Bookmark</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActionError(null)}
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-56 flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search bookmarks by title, URL, category, or tag..."
                  aria-label="Search bookmarks"
                  title="Search bookmarks by title, URL, category, or tag"
                  className="h-9 pl-8"
                />
              </div>
              <Select
                items={typeOptions}
                value={typeFilter}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setTypeFilter(value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter by Type"
                  title="Filter bookmarks by type"
                  className="h-8 w-40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {typeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                items={categoryOptions}
                value={categoryFilter}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setCategoryFilter(value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter by Category"
                  title="Filter bookmarks by category"
                  className="h-8 w-44"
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

              <Select
                items={tagOptions}
                value={tagFilter}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setTagFilter(value);
                  }
                }}
                disabled={tags.length === 0}
              >
                <SelectTrigger
                  aria-label="Filter by Tag"
                  title="Filter bookmarks by tag"
                  className="h-8 w-36"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tagOptions.map((option) => (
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
                className="h-8"
                aria-pressed={favoriteOnly}
                title={
                  favoriteOnly
                    ? 'Show all bookmarks'
                    : 'Show only favorite bookmarks'
                }
                onClick={() => setFavoriteOnly((value) => !value)}
              >
                <StarIcon
                  data-icon="inline-start"
                  className={favoriteOnly ? 'fill-current' : undefined}
                />
                Favorites
              </Button>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8"
                  title="Clear search and all bookmark filters"
                  onClick={clearFilters}
                >
                  <XIcon data-icon="inline-start" />
                  Clear Filters
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="h-9"
                title="Manage bookmark types and categories"
                onClick={() => setManageOpen(true)}
              >
                <FolderIcon data-icon="inline-start" />
                Manage Lists
              </Button>
            </div>
          </div>

          <BookmarkTable
            bookmarks={visibleBookmarks}
            onToggleFavorite={(bookmark) => {
              void handleToggleFavorite(bookmark);
            }}
            onCopyUrl={(bookmark) => {
              void handleCopyUrl(bookmark);
            }}
            copiedBookmarkId={copiedBookmarkId}
            onEdit={openEditBookmark}
            onDelete={setDeleteTarget}
            hasAnyBookmarks={bookmarks.length > 0}
            hasActiveFilters={hasActiveFilters}
            hasLists={types.length > 0 && categories.length > 0}
            onClearFilters={clearFilters}
            onAdd={openAddBookmark}
            onManageLists={() => setManageOpen(true)}
          />
        </>
      )}

      <BookmarkDialog
        open={bookmarkDialog.open}
        bookmark={bookmarkDialog.bookmark}
        types={types}
        categories={categories}
        onOpenChange={(open) =>
          setBookmarkDialog((current) => ({ ...current, open }))
        }
        onManageLists={() => setManageOpen(true)}
        onSubmit={handleBookmarkSubmit}
      />

      <BookmarkDeleteDialog
        open={deleteTarget !== null}
        bookmark={deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={handleDeleteConfirm}
      />

      <span className="sr-only" aria-live="polite">
        {copiedBookmarkId ? 'URL copied to clipboard' : ''}
      </span>

      <ManageListsDialog
        open={manageOpen}
        types={types}
        categories={categories}
        onOpenChange={setManageOpen}
        onAddType={handleAddType}
        onDeleteType={handleDeleteType}
        onAddCategory={handleAddCategory}
        onDeleteCategory={handleDeleteCategory}
      />
    </section>
  );
}
