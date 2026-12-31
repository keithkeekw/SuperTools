import type { Bookmark } from '@supertools/shared';
import {
  BookmarkIcon,
  CheckIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  SearchXIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { BookmarkFavicon } from './BookmarkFavicon';
import { bookmarkTypeBadgeClass } from './bookmark-utils';

interface BookmarkTableProps {
  bookmarks: Bookmark[];
  onToggleFavorite: (bookmark: Bookmark) => void;
  onCopyUrl: (bookmark: Bookmark) => void;
  copiedBookmarkId: string | null;
  onEdit: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
  hasAnyBookmarks: boolean;
  hasActiveFilters: boolean;
  hasLists: boolean;
  onClearFilters: () => void;
  onAdd: () => void;
  onManageLists: () => void;
}

export function BookmarkTable({
  bookmarks,
  onToggleFavorite,
  onCopyUrl,
  copiedBookmarkId,
  onEdit,
  onDelete,
  hasAnyBookmarks,
  hasActiveFilters,
  hasLists,
  onClearFilters,
  onAdd,
  onManageLists,
}: BookmarkTableProps) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10">
              <span className="sr-only">Favorite</span>
            </TableHead>
            <TableHead className="min-w-64">
              <span className="text-sm font-semibold text-foreground">
                Bookmark
              </span>
            </TableHead>
            <TableHead>
              <span className="text-sm font-semibold text-foreground">Type</span>
            </TableHead>
            <TableHead>
              <span className="text-sm font-semibold text-foreground">
                Category
              </span>
            </TableHead>
            <TableHead>
              <span className="text-sm font-semibold text-foreground">Tags</span>
            </TableHead>
            <TableHead className="text-right">
              <span className="text-sm font-semibold text-foreground">
                Actions
              </span>
            </TableHead>
          </TableRow>
        </TableHeader>

        <TableBody>
          {bookmarks.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="py-14 text-center whitespace-normal">
                {hasAnyBookmarks ? (
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <SearchXIcon
                      className="size-9 text-muted-foreground"
                      strokeWidth={1.5}
                    />
                    <p className="m-0 text-base font-semibold text-foreground">
                      No Bookmarks Found
                    </p>
                    <p className="m-0 text-sm text-muted-foreground">
                      Try adjusting your search or filters.
                    </p>
                    {hasActiveFilters && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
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
                        <BookmarkIcon aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No Bookmarks Yet</EmptyTitle>
                      <EmptyDescription>
                        Add your first bookmark to keep important links in one
                        place.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      {hasLists ? (
                        <Button type="button" size="sm" onClick={onAdd}>
                          <PlusIcon data-icon="inline-start" />
                          Add Bookmark
                        </Button>
                      ) : (
                        <Button type="button" size="sm" onClick={onManageLists}>
                          Manage Lists
                        </Button>
                      )}
                    </EmptyContent>
                  </Empty>
                )}
              </TableCell>
            </TableRow>
          ) : (
            bookmarks.map((bookmark) => (
              <TableRow
                key={bookmark.id}
                className="cursor-pointer"
                onClick={(event) => {
                  const target = event.target;
                  if (
                    target instanceof Element &&
                    target.closest('a, button')
                  ) {
                    return;
                  }
                  window.open(bookmark.url, '_blank', 'noopener,noreferrer');
                }}
              >
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={
                      bookmark.favorite
                        ? `Remove ${bookmark.title} from favorites`
                        : `Add ${bookmark.title} to favorites`
                    }
                    aria-pressed={bookmark.favorite}
                    title={
                      bookmark.favorite
                        ? 'Remove from Favorites'
                        : 'Add to Favorites'
                    }
                    onClick={() => onToggleFavorite(bookmark)}
                    className={cn(
                      'text-muted-foreground',
                      bookmark.favorite && 'text-warning hover:text-warning',
                    )}
                  >
                    <StarIcon
                      className={bookmark.favorite ? 'fill-current' : undefined}
                    />
                  </Button>
                </TableCell>
                <TableCell className="min-w-64 max-w-md whitespace-normal">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center">
                      <BookmarkFavicon bookmark={bookmark} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <a
                        href={bookmark.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${bookmark.url} in a new tab`}
                        className="block truncate rounded-sm text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {bookmark.title}
                      </a>
                      <span
                        className="block truncate text-xs text-muted-foreground"
                        title={bookmark.url}
                      >
                        {bookmark.url}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={bookmarkTypeBadgeClass(bookmark.typeId)}
                  >
                    {bookmark.typeName}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                  {bookmark.categoryName}
                </TableCell>
                <TableCell className="max-w-56 whitespace-normal">
                  {bookmark.tags.length === 0 ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {bookmark.tags.map((tag) => (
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
                        copiedBookmarkId === bookmark.id
                          ? `Copied URL for ${bookmark.title}`
                          : `Copy URL for ${bookmark.title}`
                      }
                      title={
                        copiedBookmarkId === bookmark.id
                          ? 'Copied!'
                          : 'Copy URL'
                      }
                      onClick={() => onCopyUrl(bookmark)}
                      className="text-muted-foreground"
                    >
                      {copiedBookmarkId === bookmark.id ? (
                        <CheckIcon />
                      ) : (
                        <CopyIcon />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${bookmark.title}`}
                      title="Edit Bookmark"
                      onClick={() => onEdit(bookmark)}
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${bookmark.title}`}
                      title="Delete Bookmark"
                      onClick={() => onDelete(bookmark)}
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
