import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function MarkdownLink({
  node,
  ...props
}: ComponentProps<'a'> & { node?: unknown }) {
  void node;
  return <a {...props} target="_blank" rel="noopener noreferrer" />;
}

export function NoteMarkdown({ content }: { content: string }) {
  return (
    <div className="prose max-w-none prose-sm dark:prose-invert">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: MarkdownLink }}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
