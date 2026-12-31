import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MAX_VAULT_TAG_LENGTH, MAX_VAULT_TAGS } from './vault-utils';

interface VaultTagEditorProps {
  id: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  disabled?: boolean;
}

export function VaultTagEditor({
  id,
  tags,
  onChange,
  suggestions = [],
  disabled = false,
}: VaultTagEditorProps) {
  const [tagInput, setTagInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  function addTag(raw: string) {
    const value = raw.trim();
    if (value.length === 0) {
      setTagInput('');
      setError(null);
      return;
    }
    if (value.length > MAX_VAULT_TAG_LENGTH) {
      setError(`Tags must be ${MAX_VAULT_TAG_LENGTH} characters or fewer.`);
      return;
    }
    if (
      tags.some((tag) => tag.toLocaleLowerCase() === value.toLocaleLowerCase())
    ) {
      setTagInput('');
      setError(null);
      return;
    }
    if (tags.length >= MAX_VAULT_TAGS) {
      setError(`A vault file can have at most ${MAX_VAULT_TAGS} tags.`);
      return;
    }
    onChange([...tags, value]);
    setTagInput('');
    setError(null);
  }

  function removeTag(tag: string) {
    onChange(tags.filter((item) => item !== tag));
    setError(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(tagInput);
      return;
    }
    if (event.key === 'Backspace' && tagInput.length === 0 && tags.length > 0) {
      onChange(tags.slice(0, -1));
      setError(null);
    }
  }

  const availableSuggestions = suggestions.filter(
    (suggestion) =>
      !tags.some(
        (tag) => tag.toLocaleLowerCase() === suggestion.toLocaleLowerCase(),
      ),
  );

  return (
    <div className="flex flex-col gap-1.5">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <Badge
              key={tag}
              variant="secondary"
              className="h-6 gap-1 pr-1"
              title={tag}
            >
              {tag}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove tag ${tag}`}
                title={`Remove tag ${tag}`}
                onClick={() => removeTag(tag)}
                className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
              >
                <XIcon className="size-3" aria-hidden="true" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Input
          id={id}
          value={tagInput}
          onChange={(event) => {
            setTagInput(event.target.value);
            setError(null);
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled || tags.length >= MAX_VAULT_TAGS}
          maxLength={MAX_VAULT_TAG_LENGTH}
          placeholder={
            tags.length >= MAX_VAULT_TAGS
              ? `Maximum of ${MAX_VAULT_TAGS} tags reached`
              : 'Type a tag and press Enter'
          }
          aria-label="Add tag"
          title="Type a tag and press Enter or comma to add it"
          className="h-9 min-w-0 flex-1"
          autoComplete="off"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || tagInput.trim().length === 0 || tags.length >= MAX_VAULT_TAGS}
          title="Add the typed tag"
          onClick={() => addTag(tagInput)}
        >
          <PlusIcon data-icon="inline-start" />
          Add
        </Button>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">
          Press Enter or comma to add a tag. Up to {MAX_VAULT_TAGS} tags,{' '}
          {MAX_VAULT_TAG_LENGTH} characters each.
        </p>
      )}
      {availableSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Existing tags:</span>
          {availableSuggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={disabled || tags.length >= MAX_VAULT_TAGS}
              title={`Add tag ${suggestion}`}
              onClick={() => addTag(suggestion)}
              className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
            >
              + {suggestion}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
