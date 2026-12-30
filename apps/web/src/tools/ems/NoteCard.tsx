import type { EmsNote } from '@supertools/shared';
import {
  DownloadIcon,
  FileTextIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { emsNoteAttachmentUrl } from '@/api';
import { NoteMarkdown } from './NoteMarkdown';
import {
  embeddingBadgeClass,
  embeddingStatusLabel,
  extractStatusLabel,
  formatFileSize,
  formatIsoDate,
  noteStatusBadgeClass,
  noteStatusLabel,
  sentimentBadgeClass,
  sentimentLabel,
} from './ems-note-utils';

interface NoteCardProps {
  note: EmsNote;
  similarityScore?: number;
  onEdit: (note: EmsNote) => void;
  onDelete: (note: EmsNote) => void;
  onRetry: (note: EmsNote) => void;
}

export function NoteCard({
  note,
  similarityScore,
  onEdit,
  onDelete,
  onRetry,
}: NoteCardProps) {
  const canRetry =
    note.embeddingStatus === 'failed' || note.needsReembed;

  return (
    <article className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-sm font-semibold text-foreground">
            {formatIsoDate(note.noteDate)}
          </span>
          <Badge
            variant="outline"
            className="border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300"
            title={`Note type: ${note.noteTypeName}`}
          >
            {note.noteTypeName}
          </Badge>
          <Badge
            variant="outline"
            className={cn(sentimentBadgeClass(note.sentiment))}
            title={`Sentiment: ${sentimentLabel(note.sentiment)}`}
          >
            {sentimentLabel(note.sentiment)}
          </Badge>
          <Badge
            variant="outline"
            className={cn(noteStatusBadgeClass(note.status))}
            title={`Status: ${noteStatusLabel(note.status)}`}
          >
            {noteStatusLabel(note.status)}
          </Badge>
          <Badge
            variant="outline"
            className={cn(embeddingBadgeClass(note.embeddingStatus))}
            title={`Embedding status: ${embeddingStatusLabel(note.embeddingStatus)}`}
          >
            {embeddingStatusLabel(note.embeddingStatus)}
          </Badge>
          {note.needsReembed && (
            <Badge
              variant="outline"
              className="border-warning/30 bg-warning/10 text-warning"
              title="The embedding model changed; re-embed this note for semantic search"
            >
              Needs re-embed
            </Badge>
          )}
          {typeof similarityScore === 'number' && (
            <Badge
              variant="secondary"
              title="Semantic similarity score for this search"
            >
              {Math.round(Math.max(0, Math.min(1, similarityScore)) * 100)}% match
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canRetry && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Retry embedding for ${note.title ?? formatIsoDate(note.noteDate)}`}
              title={note.needsReembed ? 'Re-embed Note' : 'Retry Embedding'}
              onClick={() => onRetry(note)}
              className="text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RefreshCwIcon />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit note from ${formatIsoDate(note.noteDate)}`}
            title="Edit Note"
            onClick={() => onEdit(note)}
            className="text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete note from ${formatIsoDate(note.noteDate)}`}
            title="Delete Note"
            onClick={() => onDelete(note)}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>

      {note.title && (
        <h3
          className="m-0 text-sm font-semibold text-foreground"
          title={note.title}
        >
          {note.title}
        </h3>
      )}

      <div className="[&_.prose>*:first-child]:mt-0 [&_.prose>*:last-child]:mb-0 [&_ol]:my-1.5 [&_p]:my-1.5 [&_pre]:my-2 [&_ul]:my-1.5">
        <NoteMarkdown content={note.body} />
      </div>

      {note.embeddingStatus === 'pending' && (
        <p className="m-0 text-xs text-muted-foreground">
          Embedding in progress…
        </p>
      )}
      {note.embeddingStatus === 'failed' && (
        <p role="alert" className="m-0 text-xs text-destructive">
          Embedding failed{note.embeddingError ? `: ${note.embeddingError}` : '.'}
        </p>
      )}
      {note.needsReembed && (
        <p className="m-0 text-xs text-warning">
          Embedding model changed. Re-embed this note to include it in semantic
          search.
        </p>
      )}

      {note.attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-border pt-2">
          {note.attachments.map((attachment) => (
            <a
              key={attachment.id}
              href={emsNoteAttachmentUrl(note.id, attachment.id)}
              download={attachment.name}
              title={`${attachment.name} — ${extractStatusLabel(attachment.extractStatus)}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FileTextIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <span className="truncate font-medium">{attachment.name}</span>
              <span className="shrink-0 text-muted-foreground">
                {formatFileSize(attachment.size)}
              </span>
              {(attachment.extractStatus === 'unsupported' ||
                attachment.extractStatus === 'failed') && (
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  not searchable
                </span>
              )}
              <DownloadIcon
                aria-hidden="true"
                className="size-3 shrink-0 text-muted-foreground"
              />
            </a>
          ))}
        </div>
      )}
    </article>
  );
}
