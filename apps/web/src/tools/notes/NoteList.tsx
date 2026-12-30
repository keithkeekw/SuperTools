import type { Note } from '@supertools/shared';
import {
  NotebookPenIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  Trash2Icon,
  XIcon,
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
import { Input } from '@/components/ui/input';
import { displayNoteTitle, formatNoteDate } from './note-utils';

interface NoteListProps {
  filteredNotes: Note[];
  hasAnyNotes: boolean;
  selectedId: string | null;
  search: string;
  onSearchChange: (value: string) => void;
  activeTag: string | null;
  onTagClick: (tag: string) => void;
  onClearTag: () => void;
  onSelect: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (note: Note) => void;
  onNewNote: () => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

function NoteRow({
  note,
  selected,
  activeTag,
  onSelect,
  onTogglePin,
  onDelete,
  onTagClick,
}: {
  note: Note;
  selected: boolean;
  activeTag: string | null;
  onSelect: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (note: Note) => void;
  onTagClick: (tag: string) => void;
}) {
  const title = displayNoteTitle(note.title);

  return (
    <div
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'group/note flex items-start gap-1 rounded-xl px-1.5 py-1.5 transition-colors',
        selected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
      )}
    >
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onSelect(note.id)}
          aria-current={selected ? 'true' : undefined}
          title={`Open note: ${title}`}
          className="flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-1 py-0.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {note.pinned ? (
              <PinIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 fill-current text-primary"
              />
            ) : null}
            <span className="truncate text-sm font-medium">{title}</span>
          </span>
          <span className="text-[11px] leading-tight text-muted-foreground">
            {formatNoteDate(note.updatedAt)}
          </span>
        </button>

        {note.tags.length > 0 && (
          <div className="mt-0.5 flex flex-wrap gap-1 px-1">
            {note.tags.map((tag) => {
              const tagActive =
                activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase();
              return (
                <Badge
                  key={tag}
                  variant="secondary"
                  render={
                    <button
                      type="button"
                      onClick={() => onTagClick(tag)}
                      aria-label={`Filter by tag ${tag}`}
                      aria-pressed={tagActive}
                      title={`Filter by tag ${tag}`}
                      className={cn(
                        'h-5 cursor-pointer px-1.5 text-[11px] transition-colors hover:bg-secondary/70 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                        tagActive && 'ring-1 ring-ring',
                      )}
                    />
                  }
                >
                  {tag}
                </Badge>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={note.pinned ? `Unpin ${title}` : `Pin ${title}`}
          title={note.pinned ? 'Unpin Note' : 'Pin Note'}
          onClick={() => onTogglePin(note.id)}
          className={cn(
            'text-muted-foreground hover:bg-background/50 hover:text-foreground',
            note.pinned && 'text-primary',
          )}
        >
          <PinIcon
            aria-hidden="true"
            className={note.pinned ? 'fill-current' : undefined}
          />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Delete ${title}`}
          title="Delete Note"
          onClick={() => onDelete(note)}
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function NoteList({
  filteredNotes,
  hasAnyNotes,
  selectedId,
  search,
  onSearchChange,
  activeTag,
  onTagClick,
  onClearTag,
  onSelect,
  onTogglePin,
  onDelete,
  onNewNote,
  onClearFilters,
  hasActiveFilters,
}: NoteListProps) {
  const pinnedNotes = filteredNotes.filter((note) => note.pinned);
  const otherNotes = filteredNotes.filter((note) => !note.pinned);

  return (
    <aside
      aria-label="Saved Notes"
      className="flex h-auto flex-col overflow-hidden rounded-2xl border border-border bg-card lg:h-[calc(100svh-13.5rem)] lg:min-h-[480px]"
    >
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search notes or #tags"
            aria-label="Search Notes"
            title="Search title, content, and tags. Use #tag (or tag:tag) for tag prefixes."
            className="h-9 pr-8 pl-8"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear Search"
              title="Clear Search"
              className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XIcon aria-hidden="true" className="size-3.5" />
            </button>
          )}
        </div>

        {activeTag !== null && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Filtered by tag</span>
            <Badge variant="secondary" className="gap-1 pr-1">
              {activeTag}
              <button
                type="button"
                onClick={onClearTag}
                aria-label={`Clear tag filter ${activeTag}`}
                title="Clear Tag Filter"
                className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon aria-hidden="true" className="size-3" />
              </button>
            </Badge>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
        {!hasAnyNotes ? (
          <Empty className="border-0 py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <NotebookPenIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No Notes Yet</EmptyTitle>
              <EmptyDescription>
                Create your first note to get started.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                size="sm"
                onClick={onNewNote}
                title="Create a new note"
              >
                <PlusIcon data-icon="inline-start" />
                New Note
              </Button>
            </EmptyContent>
          </Empty>
        ) : filteredNotes.length === 0 ? (
          <Empty className="border-0 py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchXIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No Notes Found</EmptyTitle>
              <EmptyDescription>
                Try adjusting your search or tag filter.
              </EmptyDescription>
            </EmptyHeader>
            {hasActiveFilters && (
              <EmptyContent>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClearFilters}
                >
                  Clear Filters
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <div className="flex flex-col gap-1">
            {pinnedNotes.length > 0 && (
              <section aria-label="Pinned Notes" className="flex flex-col gap-1">
                <h2 className="m-0 px-2.5 pt-1 pb-0.5 font-sans text-xs font-semibold text-muted-foreground">
                  Pinned
                </h2>
                {pinnedNotes.map((note) => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    selected={note.id === selectedId}
                    activeTag={activeTag}
                    onSelect={onSelect}
                    onTogglePin={onTogglePin}
                    onDelete={onDelete}
                    onTagClick={onTagClick}
                  />
                ))}
              </section>
            )}

            {otherNotes.length > 0 && (
              <section aria-label="Notes" className="flex flex-col gap-1">
                <h2 className="m-0 px-2.5 pt-1 pb-0.5 font-sans text-xs font-semibold text-muted-foreground">
                  Notes
                </h2>
                {otherNotes.map((note) => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    selected={note.id === selectedId}
                    activeTag={activeTag}
                    onSelect={onSelect}
                    onTogglePin={onTogglePin}
                    onDelete={onDelete}
                    onTagClick={onTagClick}
                  />
                ))}
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
