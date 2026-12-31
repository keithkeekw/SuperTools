import { useEffect, useState } from 'react';
import type { ChatMessage } from '@supertools/shared';
import {
  CheckIcon,
  CircleAlertIcon,
  CopyIcon,
  FileTextIcon,
  LoaderCircleIcon,
  PencilIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Bubble,
  BubbleContent,
} from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { MarkdownContent } from '@/components/markdown-content';
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from '@/components/ui/message';
import {
  ChainOfThoughtTrace,
  PlanPanel,
  SourcesPanel,
  ToolsPanel,
} from './chat-components';

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function MessageAction({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </Button>
  );
}

export function ChatMessageItem({
  message,
  streaming,
  busy,
  onEdit,
  onApprovePlan,
}: {
  message: ChatMessage;
  streaming: boolean;
  busy: boolean;
  onEdit: (message: ChatMessage) => void;
  onApprovePlan: (messageId: string, plan: string) => void;
}) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyContent() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable.
    }
  }

  if (isUser) {
    return (
      <Message align="end">
        <MessageContent className="items-end gap-2">
          {message.attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {message.attachments.map((attachment) => (
                <a
                  key={attachment.id}
                  href={
                    attachment.kind === 'vault' && attachment.vaultFileId
                      ? `/api/tools/vault/files/${encodeURIComponent(attachment.vaultFileId)}/content`
                      : `/api/tools/chat/attachments/${encodeURIComponent(attachment.id)}/content`
                  }
                  download={attachment.name}
                  title={`Download ${attachment.name}`}
                  className="inline-flex max-w-60 items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
                >
                  <FileTextIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{attachment.name}</span>
                </a>
              ))}
            </div>
          )}
          <Bubble align="end" variant="default">
            <BubbleContent className="whitespace-pre-wrap">
              {message.content}
            </BubbleContent>
          </Bubble>
          <MessageFooter className="gap-1 px-0">
            <span className="mr-1 font-normal">{formatTime(message.createdAt)}</span>
            <MessageAction
              label="Edit and resend message"
              disabled={busy}
              onClick={() => onEdit(message)}
            >
              <PencilIcon />
            </MessageAction>
          </MessageFooter>
        </MessageContent>
      </Message>
    );
  }

  return (
    <Message align="start">
      <MessageContent className="gap-2">
        <MessageHeader className="px-0">
          <span>SuperTools Chat</span>
          {message.kind === 'plan' && (
            <Badge variant="outline" className="ml-2 h-5">
              Plan
            </Badge>
          )}
          {message.status === 'stopped' && (
            <Badge variant="outline" className="ml-2 h-5">
              Stopped
            </Badge>
          )}
          <span className="ml-auto font-normal">
            {formatTime(message.createdAt)}
          </span>
        </MessageHeader>

        <ChainOfThoughtTrace
          trace={message.trace}
          reasoning={message.reasoning}
          streaming={streaming}
        />

        <ToolsPanel tools={message.tools} />

        {message.kind === 'plan' ? (
          <PlanPanel
            message={message}
            onApprove={onApprovePlan}
            busy={busy}
          />
        ) : message.content.length > 0 ? (
          <div className="[&_.prose>*:first-child]:mt-0 [&_.prose>*:last-child]:mb-0">
            <MarkdownContent content={message.content} />
          </div>
        ) : streaming ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-3.5 animate-spin" />
            Thinking…
          </span>
        ) : null}

        {message.status === 'error' && message.error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{message.error}</span>
          </div>
        )}

        <SourcesPanel sources={message.sources} />

        <MessageFooter className="gap-1 px-0">
          {message.content.length > 0 && (
            <MessageAction
              label={copied ? 'Copied' : 'Copy response'}
              onClick={() => void copyContent()}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </MessageAction>
          )}
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}
