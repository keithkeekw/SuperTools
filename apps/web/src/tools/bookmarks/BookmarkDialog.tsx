import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type {
  Bookmark,
  BookmarkCategory,
  BookmarkLoginType,
  BookmarkType,
} from '@supertools/shared';
import { CircleAlertIcon, XIcon } from 'lucide-react';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  BOOKMARK_LOGIN_TYPE_OPTIONS,
  errorMessage,
  isBookmarkLoginType,
  validateBookmarkUrl,
} from './bookmark-utils';

export interface BookmarkFormValues {
  title: string;
  url: string;
  typeId: string;
  categoryId: string;
  loginType: BookmarkLoginType;
  tags: string[];
  favorite: boolean;
}

interface BookmarkDialogProps {
  open: boolean;
  bookmark: Bookmark | null;
  types: BookmarkType[];
  categories: BookmarkCategory[];
  onOpenChange: (open: boolean) => void;
  onManageLists: () => void;
  onSubmit: (
    values: BookmarkFormValues,
    bookmark: Bookmark | null,
  ) => Promise<void>;
}

interface FieldErrors {
  title?: string;
  url?: string;
  type?: string;
  categoryId?: string;
  tags?: string;
}

export function BookmarkDialog({
  open,
  bookmark,
  types,
  categories,
  onOpenChange,
  onManageLists,
  onSubmit,
}: BookmarkDialogProps) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [typeId, setTypeId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [loginType, setLoginType] = useState<BookmarkLoginType>('normal_login');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(bookmark?.title ?? '');
    setUrl(bookmark?.url ?? '');
    setTypeId(bookmark?.typeId ?? types[0]?.id ?? '');
    setCategoryId(bookmark?.categoryId ?? categories[0]?.id ?? '');
    setLoginType(bookmark?.loginType ?? 'normal_login');
    setTags(bookmark?.tags ?? []);
    setTagInput('');
    setFavorite(bookmark?.favorite ?? false);
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, bookmark, types, categories]);

  function clearError(field: keyof FieldErrors) {
    setErrors((current) => {
      if (!(field in current)) {
        return current;
      }
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFormError(null);
  }

  function addTag(raw: string): string[] | null {
    const value = raw.trim();
    if (value.length === 0) {
      setTagInput('');
      return tags;
    }
    if (value.length > 32) {
      setErrors((current) => ({
        ...current,
        tags: 'Tags must be 32 characters or fewer.',
      }));
      return null;
    }
    if (
      tags.some((tag) => tag.toLocaleLowerCase() === value.toLocaleLowerCase())
    ) {
      setTagInput('');
      clearError('tags');
      return tags;
    }
    if (tags.length >= 20) {
      setErrors((current) => ({
        ...current,
        tags: 'A bookmark can have at most 20 tags.',
      }));
      return null;
    }
    const next = [...tags, value];
    setTags(next);
    setTagInput('');
    clearError('tags');
    return next;
  }

  function removeTag(tag: string) {
    setTags((current) => current.filter((item) => item !== tag));
    clearError('tags');
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(tagInput);
      return;
    }
    if (event.key === 'Backspace' && tagInput.length === 0 && tags.length > 0) {
      setTags((current) => current.slice(0, -1));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: FieldErrors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Enter a bookmark title.';
    } else if (trimmedTitle.length > 200) {
      nextErrors.title = 'Bookmark title must be 200 characters or fewer.';
    }

    const urlError = validateBookmarkUrl(url);
    if (urlError) {
      nextErrors.url = urlError;
    }

    if (types.length === 0) {
      nextErrors.type = 'Create a type before adding a bookmark.';
    } else if (
      typeId.length === 0 ||
      !types.some((type) => type.id === typeId)
    ) {
      nextErrors.type = 'Select a bookmark type.';
    }

    if (categories.length === 0) {
      nextErrors.categoryId =
        'Create a category before adding a bookmark.';
    } else if (
      categoryId.length === 0 ||
      !categories.some((category) => category.id === categoryId)
    ) {
      nextErrors.categoryId = 'Select a bookmark category.';
    }

    let finalTags = tags;
    const pendingTag = tagInput.trim();
    if (pendingTag.length > 0) {
      if (pendingTag.length > 32) {
        nextErrors.tags = 'Tags must be 32 characters or fewer.';
      } else if (
        !tags.some(
          (tag) => tag.toLocaleLowerCase() === pendingTag.toLocaleLowerCase(),
        )
      ) {
        if (tags.length >= 20) {
          nextErrors.tags = 'A bookmark can have at most 20 tags.';
        } else {
          finalTags = [...tags, pendingTag];
        }
      }
    }

    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    if (pendingTag.length > 0) {
      setTags(finalTags);
      setTagInput('');
    }

    setSaving(true);
    try {
      await onSubmit(
        {
          title: trimmedTitle,
          url: url.trim(),
          typeId,
          categoryId,
          loginType,
          tags: finalTags,
          favorite,
        },
        bookmark,
      );
      onOpenChange(false);
    } catch (submitError) {
      setFormError(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {bookmark ? 'Edit Bookmark' : 'Add Bookmark'}
          </DialogTitle>
          <DialogDescription>
            {bookmark
              ? 'Update the details for this bookmark.'
              : 'Save a link to a tool, Confluence article, or website.'}
          </DialogDescription>
        </DialogHeader>

        {(categories.length === 0 || types.length === 0) && (
          <Alert>
            <CircleAlertIcon />
            <AlertTitle>Missing Bookmark Lists</AlertTitle>
            <AlertDescription>
              {categories.length === 0 && types.length === 0
                ? 'Create at least one bookmark type and category before adding bookmarks.'
                : categories.length === 0
                  ? 'Create a bookmark category before adding bookmarks.'
                  : 'Create a bookmark type before adding bookmarks.'}
            </AlertDescription>
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                title="Manage bookmark types and categories"
                onClick={() => {
                  onOpenChange(false);
                  onManageLists();
                }}
              >
                Manage Lists
              </Button>
            </AlertAction>
          </Alert>
        )}

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor="bookmark-title">
                Title
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Input
                id="bookmark-title"
                name="title"
                type="text"
                className="h-10"
                placeholder="Enter a bookmark title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  clearError('title');
                }}
                maxLength={200}
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={
                  errors.title ? 'bookmark-title-error' : undefined
                }
              />
              {errors.title && (
                <FieldError id="bookmark-title-error">
                  {errors.title}
                </FieldError>
              )}
            </Field>

            <Field data-invalid={errors.url ? true : undefined}>
              <FieldLabel htmlFor="bookmark-url">
                URL
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Input
                id="bookmark-url"
                name="url"
                type="text"
                className="h-10"
                placeholder="https://example.com/page"
                title="Enter a full http:// or https:// URL"
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                  clearError('url');
                }}
                aria-invalid={errors.url ? true : undefined}
                aria-describedby={
                  errors.url ? 'bookmark-url-error' : 'bookmark-url-help'
                }
              />
              {errors.url ? (
                <FieldError id="bookmark-url-error">{errors.url}</FieldError>
              ) : (
                <FieldDescription id="bookmark-url-help">
                  Bookmark URLs must be valid http:// or https:// addresses.
                </FieldDescription>
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.type ? true : undefined}>
                <FieldLabel htmlFor="bookmark-type">
                  Type
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={types.map((type) => ({
                    value: type.id,
                    label: type.name,
                  }))}
                  value={typeId}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setTypeId(value);
                      clearError('type');
                    }
                  }}
                  disabled={types.length === 0}
                >
                  <SelectTrigger
                    id="bookmark-type"
                    className="h-10 w-full"
                    aria-invalid={errors.type ? true : undefined}
                    aria-describedby={
                      errors.type ? 'bookmark-type-error' : undefined
                    }
                  >
                    <SelectValue placeholder="Select a type" />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((type) => (
                      <SelectItem key={type.id} value={type.id}>
                        {type.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.type && (
                  <FieldError id="bookmark-type-error">
                    {errors.type}
                  </FieldError>
                )}
              </Field>

              <Field data-invalid={errors.categoryId ? true : undefined}>
                <FieldLabel htmlFor="bookmark-category">
                  Category
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={categories.map((category) => ({
                    value: category.id,
                    label: category.name,
                  }))}
                  value={categoryId}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setCategoryId(value);
                      clearError('categoryId');
                    }
                  }}
                  disabled={categories.length === 0}
                >
                  <SelectTrigger
                    id="bookmark-category"
                    className="h-10 w-full"
                    aria-invalid={errors.categoryId ? true : undefined}
                    aria-describedby={
                      errors.categoryId
                        ? 'bookmark-category-error'
                        : undefined
                    }
                  >
                    <SelectValue placeholder="Select a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((category) => (
                      <SelectItem key={category.id} value={category.id}>
                        {category.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.categoryId && (
                  <FieldError id="bookmark-category-error">
                    {errors.categoryId}
                  </FieldError>
                )}
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="bookmark-login-type">Login Type</FieldLabel>
              <Select
                items={BOOKMARK_LOGIN_TYPE_OPTIONS}
                value={loginType}
                onValueChange={(value) => {
                  if (isBookmarkLoginType(value)) {
                    setLoginType(value);
                    setFormError(null);
                  }
                }}
              >
                <SelectTrigger
                  id="bookmark-login-type"
                  title="Choose the login method for this bookmark"
                  className="h-10 w-full"
                >
                  <SelectValue placeholder="Select a login type" />
                </SelectTrigger>
                <SelectContent>
                  {BOOKMARK_LOGIN_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                Choose how this bookmark authenticates: MS SSO, FreeIPA, or
                Normal Login.
              </FieldDescription>
            </Field>

            <Field data-invalid={errors.tags ? true : undefined}>
              <FieldLabel htmlFor="bookmark-tags">Tags</FieldLabel>
              <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
                {tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="h-6 gap-1 pr-1">
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      aria-label={`Remove ${tag}`}
                      title={`Remove tag ${tag}`}
                      className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </Badge>
                ))}
                <input
                  id="bookmark-tags"
                  name="tags"
                  type="text"
                  value={tagInput}
                  onChange={(event) => {
                    setTagInput(event.target.value);
                    clearError('tags');
                  }}
                  onKeyDown={handleTagKeyDown}
                  onBlur={() => {
                    if (tagInput.trim().length > 0) {
                      addTag(tagInput);
                    }
                  }}
                  placeholder={
                    tags.length === 0
                      ? 'Add a tag and press Enter'
                      : 'Add another tag'
                  }
                  className="min-w-28 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                  aria-invalid={errors.tags ? true : undefined}
                  aria-describedby={
                    errors.tags ? 'bookmark-tags-error' : 'bookmark-tags-help'
                  }
                />
              </div>
              {errors.tags ? (
                <FieldError id="bookmark-tags-error">{errors.tags}</FieldError>
              ) : (
                <FieldDescription id="bookmark-tags-help">
                  Press Enter or comma to add a tag.
                </FieldDescription>
              )}
            </Field>

            <Field
              orientation="horizontal"
              className="items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3"
            >
              <FieldContent>
                <FieldLabel htmlFor="bookmark-favorite">Favorite</FieldLabel>
                <FieldDescription>
                  Show this bookmark with your favorites.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="bookmark-favorite"
                checked={favorite}
                onCheckedChange={setFavorite}
                aria-label="Favorite bookmark"
                title="Show this bookmark in Favorites and on the Dashboard"
              />
            </Field>

            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save Bookmark</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                saving || categories.length === 0 || types.length === 0
              }
            >
              {saving ? 'Saving…' : bookmark ? 'Save Changes' : 'Create Bookmark'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
