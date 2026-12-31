import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  ArrowLeftIcon,
  CheckIcon,
  CircleAlertIcon,
  EyeIcon,
  LoaderCircleIcon,
  PencilIcon,
  PinIcon,
  RotateCwIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@/components/ui/toggle-group';
import { NotePreview } from './NotePreview';
import {
  MAX_NOTE_TAGS,
  MAX_NOTE_TAG_LENGTH,
  formatSavedTime,
} from './note-utils';
import type { NoteDraft, NoteSaveState, NoteViewMode } from './useNotes';

interface NoteEditorProps {
  draft: NoteDraft;
  mode: NoteViewMode;
  onModeChange: (mode: NoteViewMode) => void;
  onDraftChange: (partial: Partial<NoteDraft>) => void;
  saveState: NoteSaveState;
  saveError: string | null;
  lastSavedAt: string | null;
  onRetrySave: () => void;
  onFlush: () => void;
  pinned: boolean;
  onTogglePin: () => void;
  onDelete: () => void;
  onBack: () => void;
  autoFocusTitle: boolean;
}

function SaveStatus({
  saveState,
  saveError,
  lastSavedAt,
  onRetrySave,
}: {
  saveState: NoteSaveState;
  saveError: string | null;
  lastSavedAt: string | null;
  onRetrySave: () => void;
}) {
  if (saveState === 'saving') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <LoaderCircleIcon
          aria-hidden="true"
          className="size-3.5 animate-spin"
        />
        Saving…
      </span>
    );
  }

  if (saveState === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 text-xs text-destructive"
      >
        <CircleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{saveError ? `Unable to save: ${saveError}` : 'Unable to save.'}</span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onRetrySave}
        >
          <RotateCwIcon data-icon="inline-start" />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
      Saved{lastSavedAt ? ` ${formatSavedTime(lastSavedAt)}` : ''}
    </span>
  );
}

export function NoteEditor({
  draft,
  mode,
  onModeChange,
  onDraftChange,
  saveState,
  saveError,
  lastSavedAt,
  onRetrySave,
  onFlush,
  pinned,
  onTogglePin,
  onDelete,
  onBack,
  autoFocusTitle,
}: NoteEditorProps) {
  const [tagInput, setTagInput] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);

  useEffect(() => {
    if (autoFocusTitle) {
      document.getElementById('note-title')?.focus();
    }
  }, [autoFocusTitle]);

  function addTag(raw: string) {
    const value = raw.trim();
    if (value.length === 0) {
      setTagInput('');
      return;
    }
    if (value.length > MAX_NOTE_TAG_LENGTH) {
      setTagError('Tags must be 32 characters or fewer.');
      return;
    }
    if (
      draft.tags.some(
        (tag) => tag.toLocaleLowerCase() === value.toLocaleLowerCase(),
      )
    ) {
      setTagInput('');
      setTagError(null);
      return;
    }
    if (draft.tags.length >= MAX_NOTE_TAGS) {
      setTagError('A note can have at most 20 tags.');
      return;
    }
    onDraftChange({ tags: [...draft.tags, value] });
    setTagInput('');
    setTagError(null);
  }

  function removeTag(tag: string) {
    onDraftChange({ tags: draft.tags.filter((item) => item !== tag) });
    setTagError(null);
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(tagInput);
      return;
    }
    if (
      event.key === 'Backspace' &&
      tagInput.length === 0 &&
      draft.tags.length > 0
    ) {
      onDraftChange({ tags: draft.tags.slice(0, -1) });
      setTagError(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 p-3 pb-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            title="Back to notes list"
            className="shrink-0 lg:hidden"
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>
          <Input
            id="note-title"
            type="text"
            value={draft.title}
            onChange={(event) => onDraftChange({ title: event.target.value })}
            onBlur={onFlush}
            placeholder="Untitled Note"
            aria-label="Note Title"
            maxLength={200}
            className="h-10 min-w-0 flex-1 text-base font-medium"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={pinned ? 'Unpin Note' : 'Pin Note'}
            title={pinned ? 'Unpin Note' : 'Pin Note'}
            onClick={onTogglePin}
            className={cn(
              'shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground',
              pinned && 'text-primary',
            )}
          >
            <PinIcon
              aria-hidden="true"
              className={pinned ? 'fill-current' : undefined}
            />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Delete Note"
            title="Delete Note"
            onClick={onDelete}
            className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <Field
            data-invalid={tagError ? true : undefined}
            className="min-w-40 flex-1 gap-1.5"
          >
            <FieldLabel htmlFor="note-tags" className="text-xs">
              Tags
            </FieldLabel>
            <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
              {draft.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="h-6 gap-1 pr-1">
                  {tag}
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    aria-label={`Remove tag ${tag}`}
                    title={`Remove tag ${tag}`}
                    className="inline-flex size-4 items-center justify-center rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <XIcon aria-hidden="true" className="size-3" />
                  </button>
                </Badge>
              ))}
              <input
                id="note-tags"
                type="text"
                value={tagInput}
                onChange={(event) => {
                  setTagInput(event.target.value);
                  setTagError(null);
                }}
                onKeyDown={handleTagKeyDown}
                onBlur={() => {
                  if (tagInput.trim().length > 0) {
                    addTag(tagInput);
                  }
                  onFlush();
                }}
                placeholder={
                  draft.tags.length === 0
                    ? 'Add a tag and press Enter'
                    : 'Add another tag'
                }
                aria-invalid={tagError ? true : undefined}
                aria-describedby={tagError ? 'note-tags-error' : undefined}
                className="min-w-28 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            {tagError && <FieldError id="note-tags-error">{tagError}</FieldError>}
          </Field>

          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            <ToggleGroup
              value={[mode]}
              onValueChange={(values) => {
                const next = values[0];
                if (next === 'edit' || next === 'preview') {
                  onModeChange(next);
                }
              }}
              variant="outline"
              size="sm"
              spacing={0}
              aria-label="Note View"
            >
              <ToggleGroupItem
                value="edit"
                className="gap-1.5 px-3"
                title="Edit note as Markdown"
              >
                <PencilIcon aria-hidden="true" />
                Edit
              </ToggleGroupItem>
              <ToggleGroupItem
                value="preview"
                className="gap-1.5 px-3"
                title="Preview rendered Markdown"
              >
                <EyeIcon aria-hidden="true" />
                Preview
              </ToggleGroupItem>
            </ToggleGroup>

            <SaveStatus
              saveState={saveState}
              saveError={saveError}
              lastSavedAt={lastSavedAt}
              onRetrySave={onRetrySave}
            />
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col p-3">
        {mode === 'edit' ? (
          <Textarea
            id="note-content"
            value={draft.content}
            onChange={(event) => onDraftChange({ content: event.target.value })}
            onBlur={onFlush}
            placeholder="Write in Markdown…"
            aria-label="Note Content"
            maxLength={200000}
            className="min-h-[50svh] flex-1 resize-none font-mono text-sm leading-relaxed [field-sizing:fixed] lg:min-h-0"
          />
        ) : (
          <NotePreview content={draft.content} />
        )}
      </div>
    </div>
  );
}
