import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { BookmarkCategory, BookmarkType } from '@supertools/shared';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { errorMessage } from './bookmark-utils';

interface ManageListsDialogProps {
  open: boolean;
  types: BookmarkType[];
  categories: BookmarkCategory[];
  onOpenChange: (open: boolean) => void;
  onAddType: (name: string) => Promise<void>;
  onDeleteType: (id: string) => Promise<void>;
  onAddCategory: (name: string) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
}

function ListItemRow({
  name,
  kindLabel,
  onDelete,
}: {
  name: string;
  kindLabel: 'type' | 'category';
  onDelete: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onDelete();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-background px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {name}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Delete ${kindLabel} ${name}`}
          title={`Delete ${kindLabel === 'type' ? 'Type' : 'Category'}`}
          disabled={pending}
          onClick={() => {
            void handleDelete();
          }}
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2Icon />
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function AddListItemForm({
  label,
  placeholder,
  submitLabel,
  onAdd,
}: {
  label: string;
  placeholder: string;
  submitLabel: string;
  onAdd: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName('');
    setAdding(false);
    setError(null);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adding) {
      return;
    }
    setAdding(true);
    setError(null);
    try {
      await onAdd(name);
      setName('');
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setAdding(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          placeholder={placeholder}
          aria-label={label}
          title={`Enter a ${label.toLowerCase()}`}
          maxLength={100}
          className="h-8 min-w-0 flex-1"
        />
        <Button type="submit" variant="outline" size="sm" disabled={adding}>
          <PlusIcon data-icon="inline-start" />
          {adding ? 'Adding…' : submitLabel}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function ListSection({
  title,
  description,
  emptyLabel,
  items,
  kindLabel,
  addLabel,
  addPlaceholder,
  addSubmitLabel,
  onAdd,
  onDelete,
}: {
  title: string;
  description: string;
  emptyLabel: string;
  items: { id: string; name: string }[];
  kindLabel: 'type' | 'category';
  addLabel: string;
  addPlaceholder: string;
  addSubmitLabel: string;
  onAdd: (name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-background p-3">
      <div>
        <p className="m-0 text-sm font-medium text-foreground">{title}</p>
        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
          {description}
        </p>
      </div>
      {items.length === 0 ? (
        <p className="m-0 rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {emptyLabel}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item) => (
            <ListItemRow
              key={item.id}
              name={item.name}
              kindLabel={kindLabel}
              onDelete={() => onDelete(item.id)}
            />
          ))}
        </div>
      )}
      <AddListItemForm
        label={addLabel}
        placeholder={addPlaceholder}
        submitLabel={addSubmitLabel}
        onAdd={onAdd}
      />
    </div>
  );
}

export function ManageListsDialog({
  open,
  types,
  categories,
  onOpenChange,
  onAddType,
  onDeleteType,
  onAddCategory,
  onDeleteCategory,
}: ManageListsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Manage Lists
          </DialogTitle>
          <DialogDescription>
            Add or remove bookmark types and categories. A list item cannot be
            deleted while bookmarks use it.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <div className="grid gap-4 sm:grid-cols-2">
            <ListSection
              title="Types"
              description="Group bookmarks by tool type, such as Internal Tool, Confluence, or Web App."
              emptyLabel="No types yet."
              items={types}
              kindLabel="type"
              addLabel="New Type Name"
              addPlaceholder="New type name"
              addSubmitLabel="Add Type"
              onAdd={onAddType}
              onDelete={onDeleteType}
            />
            <ListSection
              title="Categories"
              description="Organize bookmarks into categories, such as General, Docs, or Projects."
              emptyLabel="No categories yet."
              items={categories}
              kindLabel="category"
              addLabel="New Category Name"
              addPlaceholder="New category name"
              addSubmitLabel="Add Category"
              onAdd={onAddCategory}
              onDelete={onDeleteCategory}
            />
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            title="Close Manage Lists"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
