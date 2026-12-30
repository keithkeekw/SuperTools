import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function MarkdownLink({
  node,
  ...props
}: ComponentProps<'a'> & { node?: unknown }) {
  void node;
  const href = typeof props.href === 'string' ? props.href : null;
  return (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      title={props.title ?? (href ? `Open ${href} in a new tab` : undefined)}
    />
  );
}

export function NotePreview({ content }: { content: string }) {
  if (content.trim().length === 0) {
    return (
      <div className="flex min-h-[50svh] flex-1 items-center justify-center rounded-xl border border-dashed border-border bg-background p-6 text-sm text-muted-foreground lg:min-h-0">
        Nothing to preview yet.
      </div>
    );
  }

  return (
    <div className="min-h-[50svh] flex-1 overflow-y-auto rounded-xl border border-border bg-background p-4 lg:min-h-0">
      <div className="prose max-w-none">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{ a: MarkdownLink }}
        >
          {content}
        </ReactMarkdown>
      </div>
    </div>
  );
}
