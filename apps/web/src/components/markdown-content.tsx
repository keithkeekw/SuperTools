import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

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

export function MarkdownContent({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'prose max-w-none prose-sm dark:prose-invert [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: MarkdownLink }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
