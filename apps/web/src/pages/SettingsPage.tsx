import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type {
  AiChatProvider,
  AiChatSettings,
  AiModelScope,
  AiSettings,
  DeepSeekSettings,
  ShortcutBindings,
  UpdateInstallPhase,
  LoginBackgroundSettings,
  UpdateShortcutSettingsRequest,
  UpdateStatusResponse,
  WebSearchProvider,
  WebSearchSettings,
  WorldClockInput,
} from '@supertools/shared';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  CloudDownloadIcon,
  CommandIcon,
  DatabaseBackupIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GlobeIcon,
  GripVerticalIcon,
  ImageIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  PackageIcon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  SparklesIcon,
  SunMoonIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import {
  ApiError,
  changeAdminPassword,
  downloadBackup,
  getAiChatSettings,
  getAiSettings,
  getDeepSeekSettings,
  getLoginBackgroundSettings,
  getUpdateStatus,
  getWebSearchSettings,
  getWorldClockSettings,
  reembedAllNotes,
  resetLoginBackground,
  restoreBackup,
  retrieveAiModels,
  startUpdateInstall,
  testAiChatSettings,
  testAiSettings,
  testDeepSeekSettings,
  testWebSearchSettings,
  updateAiChatSettings,
  updateAiSettings,
  updateDeepSeekSettings,
  updateLoginBackground,
  updateWebSearchSettings,
  updateWorldClockSettings,
} from '@/api';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { MarkdownContent } from '@/components/markdown-content';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  useRegisterScreenCommands,
  type ScreenCommand,
} from '@/commands/command-context';
import {
  bindingParts,
  bindingsEqual,
  isMacPlatform,
  normalizeShortcutKey,
} from '@/commands/platform';
import { cn } from '@/lib/utils';
import loginHero from '@/assets/login-hero.webp';
import { useAppSettings } from '@/settings/AppSettingsContext';
import {
  DEFAULT_SHORTCUT_BINDINGS,
  useShortcutSettings,
} from '@/settings/ShortcutSettingsContext';
import { useUpdateCheck } from '@/settings/UpdateCheckContext';
import {
  DEFAULT_WORLD_CLOCKS,
  MAX_WORLD_CLOCKS,
  getTimeZoneOptions,
  isValidTimeZone,
  suggestClockLabel,
} from '@/settings/world-clock-utils';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function validateNewPassword(password: string): string[] {
  if (password.length === 0) {
    return ['Enter a new password.'];
  }

  const errors: string[] = [];
  if (password.length < 12) {
    errors.push('Password must be at least 12 characters long.');
  }
  if (!/[A-Za-z]/.test(password)) {
    errors.push('Password must include at least one letter.');
  }
  if (!/[0-9]/.test(password)) {
    errors.push('Password must include at least one number.');
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push('Password must include at least one special character.');
  }
  return errors;
}

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [newPasswordErrors, setNewPasswordErrors] = useState<string[]>([]);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleCurrentChange(value: string) {
    setCurrentPassword(value);
    setCurrentError(null);
    setFormError(null);
    setSuccess(null);
  }

  function handleNewChange(value: string) {
    setNewPassword(value);
    setNewPasswordErrors([]);
    setFormError(null);
    setSuccess(null);
  }

  function handleConfirmChange(value: string) {
    setConfirmPassword(value);
    setConfirmError(null);
    setFormError(null);
    setSuccess(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextCurrentError =
      currentPassword.length === 0 ? 'Enter your current password.' : null;
    const nextNewPasswordErrors = validateNewPassword(newPassword);
    let nextConfirmError: string | null = null;

    if (confirmPassword.length === 0) {
      nextConfirmError = 'Confirm your new password.';
    } else if (confirmPassword !== newPassword) {
      nextConfirmError = 'New password and confirmation do not match.';
    }

    setCurrentError(nextCurrentError);
    setNewPasswordErrors(nextNewPasswordErrors);
    setConfirmError(nextConfirmError);
    setFormError(null);
    setSuccess(null);

    if (nextCurrentError || nextNewPasswordErrors.length > 0 || nextConfirmError) {
      return;
    }

    setSubmitting(true);
    try {
      await changeAdminPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Your admin password has been changed.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setCurrentError(error.message);
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>Change Admin Password</CardTitle>
        <CardDescription>Update the password used to sign in as admin.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate>
          <FieldGroup className="gap-4">
            <Field data-invalid={currentError ? true : undefined}>
              <FieldLabel htmlFor="current-password">Current Password</FieldLabel>
              <Input
                id="current-password"
                name="currentPassword"
                type="password"
                className="h-10"
                autoComplete="current-password"
                placeholder="Enter your current password"
                value={currentPassword}
                onChange={(event) => handleCurrentChange(event.target.value)}
                required
                aria-invalid={currentError ? true : undefined}
                aria-describedby={currentError ? 'current-password-error' : undefined}
              />
              {currentError && (
                <FieldError id="current-password-error">{currentError}</FieldError>
              )}
            </Field>

            <Field data-invalid={newPasswordErrors.length > 0 ? true : undefined}>
              <FieldLabel htmlFor="new-password">New Password</FieldLabel>
              <Input
                id="new-password"
                name="newPassword"
                type="password"
                className="h-10"
                autoComplete="new-password"
                placeholder="Enter a new password"
                value={newPassword}
                onChange={(event) => handleNewChange(event.target.value)}
                required
                aria-invalid={newPasswordErrors.length > 0 ? true : undefined}
                aria-describedby={
                  newPasswordErrors.length > 0
                    ? 'new-password-help new-password-error'
                    : 'new-password-help'
                }
              />
              <FieldDescription id="new-password-help">
                Use at least 12 characters with a letter, a number, and a special character.
              </FieldDescription>
              {newPasswordErrors.length > 0 && (
                <FieldError
                  id="new-password-error"
                  errors={newPasswordErrors.map((message) => ({ message }))}
                />
              )}
            </Field>

            <Field data-invalid={confirmError ? true : undefined}>
              <FieldLabel htmlFor="confirm-password">Confirm New Password</FieldLabel>
              <Input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                className="h-10"
                autoComplete="new-password"
                placeholder="Confirm your new password"
                value={confirmPassword}
                onChange={(event) => handleConfirmChange(event.target.value)}
                required
                aria-invalid={confirmError ? true : undefined}
                aria-describedby={confirmError ? 'confirm-password-error' : undefined}
              />
              {confirmError && (
                <FieldError id="confirm-password-error">{confirmError}</FieldError>
              )}
            </Field>

            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Change Password</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Password Updated</AlertTitle>
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={submitting}
                title="Change the admin password"
              >
                {submitting ? 'Updating Password…' : 'Update Password'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

const MAX_LOGIN_IMAGE_BYTES = 10 * 1024 * 1024;
const LOGIN_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function isSupportedLoginImage(file: File): boolean {
  const type = file.type.toLowerCase();
  if (LOGIN_IMAGE_TYPES.has(type)) {
    return true;
  }
  if (type.length > 0) {
    return false;
  }
  return /\.(png|jpe?g|webp|gif)$/i.test(file.name);
}

function readLoginImageBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function formatLoginImageSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function LoginBackgroundCard() {
  const [settings, setSettings] = useState<LoginBackgroundSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSettings(null);
    setLoadError(null);
    getLoginBackgroundSettings().then(
      (next) => {
        if (!cancelled) {
          setSettings(next);
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setLoadError(errorMessage(error));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  const currentImageUrl =
    settings?.custom && settings.url
      ? `${settings.url}?v=${encodeURIComponent(settings.updatedAt ?? '')}`
      : loginHero;
  const previewSrc = previewUrl ?? currentImageUrl;
  const busy = saving || resetting;

  function handleFileSelection(file: File | null) {
    setFormError(null);
    setSuccess(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!isSupportedLoginImage(file)) {
      setSelectedFile(null);
      setFormError('Choose a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_LOGIN_IMAGE_BYTES) {
      setSelectedFile(null);
      setFormError('Login image must be 10 MB or smaller.');
      return;
    }
    setSelectedFile(file);
  }

  async function handleSaveImage() {
    if (!selectedFile || busy) {
      return;
    }
    setSaving(true);
    setFormError(null);
    setSuccess(null);
    try {
      const dataBase64 = await readLoginImageBase64(selectedFile);
      const saved = await updateLoginBackground(dataBase64);
      setSettings(saved);
      setSelectedFile(null);
      setSuccess('Login image updated.');
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleResetImage() {
    if (busy) {
      return;
    }
    setResetting(true);
    setFormError(null);
    setSuccess(null);
    try {
      const saved = await resetLoginBackground();
      setSettings(saved);
      setSelectedFile(null);
      setSuccess('Login image reset to the default.');
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setResetting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex items-center gap-2">
          <ImageIcon
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          <CardTitle>Login Image</CardTitle>
        </div>
        <CardDescription>
          Change the background image shown on the Sign In page. The image is
          stored locally in SQLite.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {settings === null && loadError === null ? (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading Login Image…</span>
            <Skeleton className="aspect-[4/3] w-full rounded-xl" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : settings === null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Login Image</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load login image settings.'}
            </AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                title="Retry loading login image settings"
                onClick={() => setReloadToken((token) => token + 1)}
              >
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-muted">
                <img
                  src={previewSrc}
                  alt="Login page image preview"
                  className="size-full object-cover object-[65%_50%]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-linear-to-t from-slate-950/80 via-slate-950/25 to-slate-900/5"
                />
                <span className="absolute bottom-2 left-3 rounded-full bg-slate-950/65 px-2 py-0.5 text-[11px] font-medium text-slate-50">
                  {previewUrl
                    ? 'New Image Preview'
                    : settings.custom
                      ? 'Custom Login Image'
                      : 'Default Login Image'}
                </span>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                {selectedFile
                  ? `Selected: ${selectedFile.name} (${formatLoginImageSize(selectedFile.size)})`
                  : settings.custom && settings.size !== null
                    ? `Current custom image (${formatLoginImageSize(settings.size)})`
                    : 'Using the default image.'}
              </p>
            </div>

            <Field>
              <FieldLabel htmlFor="login-background-file">
                Choose Image
              </FieldLabel>
              <Input
                id="login-background-file"
                name="loginBackgroundFile"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={busy}
                title="Choose a new image for the Sign In page"
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
                onChange={(event) => {
                  handleFileSelection(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }}
              />
              <FieldDescription>
                Recommended minimum resolution is{' '}
                <strong>1600 × 1200 px</strong> for the best fit (landscape or
                4:3 works best; the image is cropped to fill the Sign In
                panel). PNG, JPEG, WebP, or GIF up to 10 MB.
              </FieldDescription>
            </Field>

            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save Login Image</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Login Image Updated</AlertTitle>
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={!selectedFile || busy}
                title={
                  selectedFile
                    ? 'Save the selected login image'
                    : 'Choose an image first'
                }
                onClick={() => void handleSaveImage()}
              >
                <SaveIcon data-icon="inline-start" />
                {saving ? 'Saving…' : 'Save Image'}
              </Button>
              {selectedFile && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  title="Discard the selected image"
                  onClick={() => {
                    setSelectedFile(null);
                    setFormError(null);
                    setSuccess(null);
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={!settings.custom || busy}
                title={
                  settings.custom
                    ? 'Restore the bundled default login image'
                    : 'Already using the default login image'
                }
                onClick={() => void handleResetImage()}
              >
                <RefreshCwIcon data-icon="inline-start" />
                {resetting ? 'Resetting…' : 'Reset to Default'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function SortableAppRow({
  tool,
  enabled,
  toggleDisabled,
  onToggle,
}: {
  tool: { id: string; name: string; description: string };
  enabled: boolean;
  toggleDisabled: boolean;
  onToggle: (enabled: boolean) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tool.id });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : undefined,
    position: 'relative',
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-3 bg-card py-3 first:pt-0 last:pb-0"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${tool.name}`}
        title="Drag to reorder"
        className="inline-flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      >
        <GripVerticalIcon className="size-4" />
      </button>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <PackageIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate text-sm font-medium text-foreground">
          {tool.name}
        </p>
        <p className="m-0 mt-0.5 text-sm text-muted-foreground">
          {tool.description}
        </p>
      </div>
      <Switch
        id={`app-toggle-${tool.id}`}
        checked={enabled}
        disabled={toggleDisabled}
        onCheckedChange={onToggle}
        aria-label={`Enable ${tool.name}`}
        title={
          enabled
            ? `Hide ${tool.name} from the sidebar and block its page`
            : `Show ${tool.name} in the sidebar`
        }
      />
    </li>
  );
}

function AppsSettingsCard() {
  const {
    status,
    error,
    orderedTools,
    isToolEnabled,
    setToolEnabled,
    setToolOrder,
    reload,
  } = useAppSettings();
  const [pendingIds, setPendingIds] = useState<Record<string, boolean>>({});
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function handleToggle(toolId: string, enabled: boolean) {
    setPendingIds((current) => ({ ...current, [toolId]: true }));
    setToggleError(null);

    try {
      await setToolEnabled(toolId, enabled);
    } catch (updateError) {
      setToggleError(errorMessage(updateError));
    } finally {
      setPendingIds((current) => {
        const next = { ...current };
        delete next[toolId];
        return next;
      });
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    const ids = orderedTools.map((tool) => tool.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) {
      return;
    }
    const nextIds = arrayMove(ids, oldIndex, newIndex);
    setOrderError(null);
    try {
      await setToolOrder(nextIds);
    } catch (updateError) {
      setOrderError(errorMessage(updateError));
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>Apps</CardTitle>
        <CardDescription>
          Choose which apps appear in the sidebar. Drag apps to change their
          order.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {status === 'loading' ? (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Loading Apps…</span>
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <Skeleton className="size-9 shrink-0 rounded-xl" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-48" />
                </div>
                <Skeleton className="h-5 w-8 rounded-full" />
              </div>
            ))}
          </div>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Apps</AlertTitle>
            <AlertDescription>{error ?? 'Unable to load apps.'}</AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={reload}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : orderedTools.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border px-4 py-8 text-center">
            <PackageIcon className="size-6 text-muted-foreground" />
            <p className="m-0 text-sm font-medium text-foreground">No Apps Yet</p>
            <p className="m-0 text-sm text-muted-foreground">
              Installed apps will appear here once they are available.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {toggleError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Update App</AlertTitle>
                <AlertDescription>{toggleError}</AlertDescription>
              </Alert>
            )}
            {orderError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Reorder Apps</AlertTitle>
                <AlertDescription>{orderError}</AlertDescription>
              </Alert>
            )}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => void handleDragEnd(event)}
            >
              <SortableContext
                items={orderedTools.map((tool) => tool.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
                  {orderedTools.map((tool) => (
                    <SortableAppRow
                      key={tool.id}
                      tool={tool}
                      enabled={isToolEnabled(tool.id)}
                      toggleDisabled={Boolean(pendingIds[tool.id])}
                      onToggle={(checked) => handleToggle(tool.id, checked)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function useModelRetrieval({
  scope,
  baseUrl,
  apiKey,
  useSavedApiKey,
}: {
  scope: AiModelScope;
  baseUrl: string;
  apiKey: string;
  useSavedApiKey: boolean;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    setModels([]);
    setError(null);
  }, [scope, baseUrl, apiKey, useSavedApiKey]);

  async function retrieve() {
    if (loadingRef.current) {
      return;
    }
    if (baseUrl.trim().length === 0) {
      setError('Enter a Base URL first.');
      return;
    }
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const result = await retrieveAiModels({
        scope,
        baseUrl: baseUrl.trim(),
        ...(apiKey.trim().length > 0 ? { apiKey: apiKey.trim() } : {}),
        useSavedApiKey,
      });
      setModels(result.models);
      if (result.models.length === 0) {
        setError('The provider returned no models.');
      }
    } catch (retrieveError) {
      setModels([]);
      setError(errorMessage(retrieveError));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  return { models, loading, error, retrieve };
}

function ModelField({
  id,
  name,
  label,
  description,
  placeholder,
  value,
  onChange,
  models,
  presetModels = [],
  retrieving,
  retrieveError,
  canRetrieve,
  onRetrieve,
}: {
  id: string;
  name: string;
  label: string;
  description: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  models: string[];
  presetModels?: string[];
  retrieving: boolean;
  retrieveError: string | null;
  canRetrieve: boolean;
  onRetrieve: () => void;
}) {
  const selectableModels: string[] = [];
  const seenModels = new Set<string>();
  const addModel = (model: string) => {
    if (model.length > 0 && !seenModels.has(model)) {
      seenModels.add(model);
      selectableModels.push(model);
    }
  };
  const trimmedValue = value.trim();
  if (trimmedValue.length > 0 && !models.includes(trimmedValue)) {
    addModel(trimmedValue);
  }
  for (const model of models) {
    addModel(model);
  }
  for (const model of presetModels) {
    addModel(model);
  }
  const selectedValue = selectableModels.includes(value)
    ? value
    : undefined;
  return (
    <Field data-invalid={retrieveError ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          name={name}
          type="text"
          className="h-10 min-w-0 flex-1"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <Button
          type="button"
          variant="outline"
          className="h-10"
          disabled={!canRetrieve || retrieving}
          title="Fetch available models from the provider"
          onClick={onRetrieve}
        >
          {retrieving ? 'Retrieving…' : 'Retrieve Models'}
        </Button>
      </div>
      {selectableModels.length > 0 && (
        <Select
          items={selectableModels.map((model) => ({
            value: model,
            label: model,
          }))}
          value={selectedValue}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onChange(next);
            }
          }}
        >
          <SelectTrigger
            aria-label={`Pick ${label}`}
            title={`Pick ${label} from the available models`}
            className="h-9 w-full"
          >
            <SelectValue placeholder={`Pick a ${label}`} />
          </SelectTrigger>
          <SelectContent>
            {selectableModels.map((model) => (
              <SelectItem key={model} value={model}>
                {model}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {retrieveError ? (
        <FieldError>{retrieveError}</FieldError>
      ) : (
        <FieldDescription>{description}</FieldDescription>
      )}
    </Field>
  );
}

const CHAT_PROVIDER_OPTIONS: { value: AiChatProvider; label: string }[] = [
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'openai_compatible', label: 'OpenAI-compatible' },
];

function ChatProviderCard() {
  const [settings, setSettings] = useState<AiChatSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [provider, setProvider] = useState<AiChatProvider>('deepseek');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState('');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [clearOpenaiApiKey, setClearOpenaiApiKey] = useState(false);
  const [openaiChatModel, setOpenaiChatModel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const modelRetrieval = useModelRetrieval({
    scope: 'chat',
    baseUrl: openaiBaseUrl,
    apiKey: openaiApiKey,
    useSavedApiKey: !clearOpenaiApiKey,
  });
  const canRetrieveModels =
    openaiBaseUrl.trim().length > 0 &&
    (openaiApiKey.trim().length > 0 ||
      (Boolean(settings?.openaiCompatible.apiKeyConfigured) &&
        !clearOpenaiApiKey));

  function applySettings(next: AiChatSettings) {
    setSettings(next);
    setProvider(next.provider);
    setOpenaiBaseUrl(next.openaiCompatible.baseUrl);
    setOpenaiChatModel(next.openaiCompatible.chatModel);
    setOpenaiApiKey('');
    setClearOpenaiApiKey(false);
  }

  async function loadSettings() {
    setLoadError(null);
    try {
      applySettings(await getAiChatSettings());
    } catch (loadFailure) {
      setLoadError(errorMessage(loadFailure));
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  function currentInput() {
    return {
      provider,
      openaiBaseUrl: openaiBaseUrl.trim(),
      openaiChatModel: openaiChatModel.trim(),
      ...(clearOpenaiApiKey
        ? { clearOpenaiApiKey: true }
        : openaiApiKey.trim().length > 0
          ? { openaiApiKey: openaiApiKey.trim() }
          : {}),
    };
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const saved = await updateAiChatSettings(currentInput());
      applySettings(saved);
      setSuccess('Chat provider settings saved.');
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setTesting(true);
    try {
      const result = await testAiChatSettings(currentInput());
      setSuccess(`Connection successful. Model: ${result.model}.`);
    } catch (testError) {
      setFormError(errorMessage(testError));
    } finally {
      setTesting(false);
    }
  }

  const selectedConfigured =
    settings !== null &&
    (provider === 'deepseek'
      ? settings.deepseekConfigured
      : settings.openaiCompatible.configured);

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>Chat Provider</CardTitle>
        <CardDescription>
          Select which AI provider the Chat tool and EMS Ask use for
          conversations. Ask also requires the embeddings provider below for
          RAG retrieval.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings === null && loadError === null ? (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Loading Chat Provider Settings…</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : settings === null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Chat Provider Settings</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load chat provider settings.'}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void loadSettings()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <form onSubmit={handleSave} noValidate>
            <FieldGroup className="gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  <SparklesIcon className="size-3" aria-hidden="true" />
                  {selectedConfigured ? 'Configured' : 'Not configured'}
                </span>
                {provider === 'openai_compatible' &&
                  settings.openaiCompatible.apiKeyConfigured &&
                  settings.openaiCompatible.apiKeyMasked && (
                    <span className="text-xs text-muted-foreground">
                      Saved key: {settings.openaiCompatible.apiKeyMasked}
                    </span>
                  )}
              </div>

              <Field>
                <FieldLabel htmlFor="chat-provider">Provider</FieldLabel>
                <Select
                  items={CHAT_PROVIDER_OPTIONS}
                  value={provider}
                  onValueChange={(value) => {
                    if (value === 'deepseek' || value === 'openai_compatible') {
                      setProvider(value);
                      setFormError(null);
                      setSuccess(null);
                    }
                  }}
                >
                  <SelectTrigger id="chat-provider" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHAT_PROVIDER_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  DeepSeek uses the settings in the DeepSeek card below.
                  OpenAI-compatible uses its own Base URL, API key, and Chat
                  Model, separate from embeddings.
                </FieldDescription>
              </Field>

              {provider === 'deepseek' ? (
                <Alert>
                  <CircleAlertIcon />
                  <AlertTitle>Using DeepSeek</AlertTitle>
                  <AlertDescription>
                    {settings.deepseekConfigured
                      ? 'Chat and Ask will use the Base URL, API key, and Chat Model from the DeepSeek card below.'
                      : 'DeepSeek is not configured yet. Save the DeepSeek card below before using Chat or Ask.'}
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <Field>
                    <FieldLabel htmlFor="chat-openai-base-url">
                      Base URL
                    </FieldLabel>
                    <Input
                      id="chat-openai-base-url"
                      name="openaiBaseUrl"
                      type="url"
                      className="h-10"
                      placeholder="https://api.openai.com/v1"
                      value={openaiBaseUrl}
                      onChange={(event) => {
                        setOpenaiBaseUrl(event.target.value);
                        setFormError(null);
                        setSuccess(null);
                      }}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <FieldDescription>
                      OpenAI-compatible chat API root, for example
                      https://api.openai.com/v1 or a local server URL.
                    </FieldDescription>
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="chat-openai-api-key">
                      API Key
                    </FieldLabel>
                    <Input
                      id="chat-openai-api-key"
                      name="openaiApiKey"
                      type="password"
                      className="h-10"
                      placeholder={
                        settings.openaiCompatible.apiKeyConfigured
                          ? 'Leave blank to keep the saved key'
                          : 'Enter your API key'
                      }
                      value={openaiApiKey}
                      onChange={(event) => {
                        setOpenaiApiKey(event.target.value);
                        setFormError(null);
                        setSuccess(null);
                      }}
                      onBlur={() => {
                        if (
                          openaiApiKey.trim().length > 0 &&
                          openaiBaseUrl.trim().length > 0
                        ) {
                          void modelRetrieval.retrieve();
                        }
                      }}
                      autoComplete="off"
                      disabled={clearOpenaiApiKey}
                    />
                    <FieldDescription>
                      Stored locally. Responses only ever show a masked key.
                    </FieldDescription>
                  </Field>

                  {settings.openaiCompatible.apiKeyConfigured && (
                    <label className="flex items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={clearOpenaiApiKey}
                        onChange={(event) => {
                          setClearOpenaiApiKey(event.target.checked);
                          setFormError(null);
                          setSuccess(null);
                        }}
                        className="size-4 accent-primary"
                      />
                      Clear saved API key
                    </label>
                  )}

                  <ModelField
                    id="chat-openai-model"
                    name="openaiChatModel"
                    label="Chat Model"
                    description="Model used for Chat tool conversations and EMS Ask responses and follow-up suggestions."
                    placeholder="gpt-4o-mini"
                    value={openaiChatModel}
                    onChange={(value) => {
                      setOpenaiChatModel(value);
                      setFormError(null);
                      setSuccess(null);
                    }}
                    models={modelRetrieval.models}
                    presetModels={['gpt-4o-mini', 'gpt-4o']}
                    retrieving={modelRetrieval.loading}
                    retrieveError={modelRetrieval.error}
                    canRetrieve={canRetrieveModels}
                    onRetrieve={() => void modelRetrieval.retrieve()}
                  />
                </>
              )}

              {formError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Chat Provider Request Failed</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              {success && (
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>Chat Provider Settings</AlertTitle>
                  <AlertDescription>{success}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={saving}
                  title="Save chat provider settings"
                >
                  <SaveIcon data-icon="inline-start" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
                {provider === 'openai_compatible' && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={testing || saving}
                    title="Test the OpenAI-compatible chat connection"
                    onClick={() => void handleTest()}
                  >
                    {testing ? 'Testing…' : 'Test Connection'}
                  </Button>
                )}
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function AiSettingsCard() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [embeddingModel, setEmbeddingModel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [reembedding, setReembedding] = useState(false);
  const modelRetrieval = useModelRetrieval({
    scope: 'embeddings',
    baseUrl,
    apiKey,
    useSavedApiKey: !clearApiKey,
  });
  const canRetrieveModels =
    baseUrl.trim().length > 0 &&
    (apiKey.trim().length > 0 ||
      (Boolean(settings?.apiKeyConfigured) && !clearApiKey));

  function applySettings(next: AiSettings) {
    setSettings(next);
    setBaseUrl(next.baseUrl);
    setEmbeddingModel(next.embeddingModel);
    setApiKey('');
    setClearApiKey(false);
  }

  async function loadSettings() {
    setLoadError(null);
    try {
      applySettings(await getAiSettings());
    } catch (loadFailure) {
      setLoadError(errorMessage(loadFailure));
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  function currentInput() {
    return {
      baseUrl: baseUrl.trim(),
      embeddingModel: embeddingModel.trim(),
      ...(clearApiKey
        ? { clearApiKey: true }
        : apiKey.trim().length > 0
          ? { apiKey: apiKey.trim() }
          : {}),
    };
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const saved = await updateAiSettings(currentInput());
      applySettings(saved);
      setSuccess('AI settings saved. New and updated notes will be embedded in the background.');
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setTesting(true);
    try {
      const result = await testAiSettings(currentInput());
      setSuccess(`Connection successful. Embedding dimensions: ${result.dimensions}.`);
    } catch (testError) {
      setFormError(errorMessage(testError));
    } finally {
      setTesting(false);
    }
  }

  async function handleReembed() {
    if (reembedding) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setReembedding(true);
    try {
      const result = await reembedAllNotes();
      setSuccess(
        result.queued === 0
          ? 'There are no notes to re-embed.'
          : `Queued ${result.queued} note${result.queued === 1 ? '' : 's'} for re-embedding.`,
      );
    } catch (reembedError) {
      setFormError(errorMessage(reembedError));
    } finally {
      setReembedding(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>AI</CardTitle>
        <CardDescription>
          Connect an OpenAI-compatible embeddings provider for semantic search
          and automated note indexing. The API key is stored locally in SQLite
          and is never shown again after saving.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings === null && loadError === null ? (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Loading AI Settings…</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : settings === null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load AI Settings</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load AI settings.'}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void loadSettings()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <form onSubmit={handleSave} noValidate>
            <FieldGroup className="gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  <SparklesIcon className="size-3" aria-hidden="true" />
                  {settings.configured ? 'Configured' : 'Not configured'}
                </span>
                {settings.apiKeyConfigured && settings.apiKeyMasked && (
                  <span className="text-xs text-muted-foreground">
                    Saved key: {settings.apiKeyMasked}
                  </span>
                )}
              </div>

              <Field>
                <FieldLabel htmlFor="ai-base-url">Base URL</FieldLabel>
                <Input
                  id="ai-base-url"
                  name="baseUrl"
                  type="url"
                  className="h-10"
                  placeholder="https://api.openai.com/v1"
                  value={baseUrl}
                  onChange={(event) => {
                    setBaseUrl(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                />
                <FieldDescription>
                  OpenAI-compatible API root, for example
                  https://api.openai.com/v1 or a local server URL.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="ai-api-key">API Key</FieldLabel>
                <Input
                  id="ai-api-key"
                  name="apiKey"
                  type="password"
                  className="h-10"
                  placeholder={
                    settings.apiKeyConfigured
                      ? 'Leave blank to keep the saved key'
                      : 'Enter your API key'
                  }
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  onBlur={() => {
                    if (
                      apiKey.trim().length > 0 &&
                      baseUrl.trim().length > 0
                    ) {
                      void modelRetrieval.retrieve();
                    }
                  }}
                  autoComplete="off"
                  disabled={clearApiKey}
                />
                <FieldDescription>
                  Stored locally. Responses only ever show a masked key.
                </FieldDescription>
              </Field>

              {settings.apiKeyConfigured && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={clearApiKey}
                    onChange={(event) => {
                      setClearApiKey(event.target.checked);
                      setFormError(null);
                      setSuccess(null);
                    }}
                    className="size-4 accent-primary"
                  />
                  Clear saved API key
                </label>
              )}

              <ModelField
                id="ai-embedding-model"
                name="embeddingModel"
                label="Embedding Model"
                description="Embedding model used for semantic search and note indexing. Changing the model makes existing embeddings incompatible; notes are marked as needing re-embed. Use Re-embed All Notes after changing models."
                placeholder="text-embedding-3-small"
                value={embeddingModel}
                onChange={(value) => {
                  setEmbeddingModel(value);
                  setFormError(null);
                  setSuccess(null);
                }}
                models={modelRetrieval.models}
                presetModels={[
                  'text-embedding-3-small',
                  'text-embedding-3-large',
                  'text-embedding-ada-002',
                ]}
                retrieving={modelRetrieval.loading}
                retrieveError={modelRetrieval.error}
                canRetrieve={canRetrieveModels}
                onRetrieve={() => void modelRetrieval.retrieve()}
              />

              {formError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>AI Request Failed</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              {success && (
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>AI Settings</AlertTitle>
                  <AlertDescription>{success}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={saving}
                  title="Save embeddings settings"
                >
                  <SaveIcon data-icon="inline-start" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || saving}
                  title="Test the embeddings provider connection"
                  onClick={() => void handleTest()}
                >
                  {testing ? 'Testing…' : 'Test Connection'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={reembedding || saving}
                  title="Queue re-embedding for all notes using the current model"
                  onClick={() => void handleReembed()}
                >
                  <RefreshCwIcon
                    data-icon="inline-start"
                    className={reembedding ? 'animate-spin' : undefined}
                  />
                  {reembedding ? 'Queuing…' : 'Re-embed All Notes'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function DeepSeekSettingsCard() {
  const [settings, setSettings] = useState<DeepSeekSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [model, setModel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const modelRetrieval = useModelRetrieval({
    scope: 'deepseek',
    baseUrl,
    apiKey,
    useSavedApiKey: !clearApiKey,
  });
  const canRetrieveModels =
    baseUrl.trim().length > 0 &&
    (apiKey.trim().length > 0 ||
      (Boolean(settings?.apiKeyConfigured) && !clearApiKey));

  function applySettings(next: DeepSeekSettings) {
    setSettings(next);
    setBaseUrl(next.baseUrl);
    setModel(next.model);
    setApiKey('');
    setClearApiKey(false);
  }

  async function loadSettings() {
    setLoadError(null);
    try {
      applySettings(await getDeepSeekSettings());
    } catch (loadFailure) {
      setLoadError(errorMessage(loadFailure));
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  function currentInput() {
    return {
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      ...(clearApiKey
        ? { clearApiKey: true }
        : apiKey.trim().length > 0
          ? { apiKey: apiKey.trim() }
          : {}),
    };
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const saved = await updateDeepSeekSettings(currentInput());
      applySettings(saved);
      setSuccess('DeepSeek settings saved.');
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) {
      return;
    }
    setFormError(null);
    setSuccess(null);
    setTesting(true);
    try {
      const result = await testDeepSeekSettings(currentInput());
      setSuccess(`Connection successful. Model: ${result.model}.`);
    } catch (testError) {
      setFormError(errorMessage(testError));
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>DeepSeek</CardTitle>
        <CardDescription>
          Configure DeepSeek API access for Chat and EMS Ask. The API key is
          stored locally in SQLite and is never shown again after saving.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings === null && loadError === null ? (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Loading DeepSeek Settings…</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : settings === null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load DeepSeek Settings</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load DeepSeek settings.'}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void loadSettings()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <form onSubmit={handleSave} noValidate>
            <FieldGroup className="gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  <SparklesIcon className="size-3" aria-hidden="true" />
                  {settings.configured ? 'Configured' : 'Not configured'}
                </span>
                {settings.apiKeyConfigured && settings.apiKeyMasked && (
                  <span className="text-xs text-muted-foreground">
                    Saved key: {settings.apiKeyMasked}
                  </span>
                )}
              </div>

              <Field>
                <FieldLabel htmlFor="deepseek-base-url">Base URL</FieldLabel>
                <Input
                  id="deepseek-base-url"
                  name="deepseekBaseUrl"
                  type="url"
                  className="h-10"
                  placeholder="https://api.deepseek.com"
                  value={baseUrl}
                  onChange={(event) => {
                    setBaseUrl(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                />
                <FieldDescription>
                  DeepSeek API root, for example https://api.deepseek.com.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="deepseek-api-key">API Key</FieldLabel>
                <Input
                  id="deepseek-api-key"
                  name="deepseekApiKey"
                  type="password"
                  className="h-10"
                  placeholder={
                    settings.apiKeyConfigured
                      ? 'Leave blank to keep the saved key'
                      : 'Enter your DeepSeek API key'
                  }
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  onBlur={() => {
                    if (
                      apiKey.trim().length > 0 &&
                      baseUrl.trim().length > 0
                    ) {
                      void modelRetrieval.retrieve();
                    }
                  }}
                  autoComplete="off"
                  disabled={clearApiKey}
                />
                <FieldDescription>
                  Stored locally. Responses only ever show a masked key.
                </FieldDescription>
              </Field>

              {settings.apiKeyConfigured && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={clearApiKey}
                    onChange={(event) => {
                      setClearApiKey(event.target.checked);
                      setFormError(null);
                      setSuccess(null);
                    }}
                    className="size-4 accent-primary"
                  />
                  Clear saved API key
                </label>
              )}

              <ModelField
                id="deepseek-model"
                name="deepseekModel"
                label="Chat Model"
                description="DeepSeek chat model used for Chat tool conversations and EMS Ask responses and follow-up suggestions, for example deepseek-chat or deepseek-reasoner."
                placeholder="deepseek-chat"
                value={model}
                onChange={(value) => {
                  setModel(value);
                  setFormError(null);
                  setSuccess(null);
                }}
                models={modelRetrieval.models}
                presetModels={['deepseek-chat', 'deepseek-reasoner']}
                retrieving={modelRetrieval.loading}
                retrieveError={modelRetrieval.error}
                canRetrieve={canRetrieveModels}
                onRetrieve={() => void modelRetrieval.retrieve()}
              />

              {formError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>DeepSeek Request Failed</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              {success && (
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>DeepSeek Settings</AlertTitle>
                  <AlertDescription>{success}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={saving}
                  title="Save DeepSeek settings"
                >
                  <SaveIcon data-icon="inline-start" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || saving}
                  title="Test the DeepSeek connection"
                  onClick={() => void handleTest()}
                >
                  {testing ? 'Testing…' : 'Test Connection'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

const WEB_SEARCH_PROVIDER_OPTIONS: {
  value: WebSearchProvider;
  label: string;
  baseUrl: string;
}[] = [
  { value: 'tavily', label: 'Tavily', baseUrl: 'https://api.tavily.com' },
  {
    value: 'firecrawl',
    label: 'Firecrawl',
    baseUrl: 'https://api.firecrawl.dev',
  },
];

function WebSearchSettingsCard() {
  const [settings, setSettings] = useState<WebSearchSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [provider, setProvider] = useState<WebSearchProvider>('tavily');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const providerLabel =
    WEB_SEARCH_PROVIDER_OPTIONS.find((option) => option.value === provider)
      ?.label ?? 'Tavily';
  const providerItems = WEB_SEARCH_PROVIDER_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  }));

  function applySettings(next: WebSearchSettings) {
    setSettings(next);
    setProvider(next.provider);
    setBaseUrl(next.baseUrl);
    setApiKey('');
    setClearApiKey(false);
  }

  async function loadSettings() {
    setLoadError(null);
    try {
      applySettings(await getWebSearchSettings());
    } catch (loadFailure) {
      setLoadError(errorMessage(loadFailure));
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  function currentInput() {
    return {
      provider,
      baseUrl: baseUrl.trim(),
      ...(clearApiKey
        ? { clearApiKey: true }
        : apiKey.trim().length > 0
          ? { apiKey: apiKey.trim() }
          : {}),
    };
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const saved = await updateWebSearchSettings(currentInput());
      applySettings(saved);
      setSuccess('Web Search settings saved.');
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) return;
    setFormError(null);
    setSuccess(null);
    setTesting(true);
    try {
      const result = await testWebSearchSettings(currentInput());
      setSuccess(
        `Connection successful. ${
          result.provider === 'firecrawl' ? 'Firecrawl' : 'Tavily'
        } search is ready.`,
      );
    } catch (testError) {
      setFormError(errorMessage(testError));
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex items-center gap-2">
          <GlobeIcon
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          <CardTitle>Web Search</CardTitle>
        </div>
        <CardDescription>
          Configure Tavily or Firecrawl web search for Chat web tools. The
          API key is stored locally in SQLite and is never shown again after
          saving.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings === null && loadError === null ? (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Loading Web Search Settings…</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : settings === null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Web Search Settings</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load Web Search settings.'}
            </AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadSettings()}
              >
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <form onSubmit={handleSave} noValidate>
            <FieldGroup className="gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Provider: {providerLabel}</Badge>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {settings.configured && provider === settings.provider
                    ? 'Configured'
                    : 'Not configured'}
                </span>
                {settings.apiKeyConfigured &&
                  settings.apiKeyMasked &&
                  provider === settings.provider && (
                    <span className="text-xs text-muted-foreground">
                      Saved key: {settings.apiKeyMasked}
                    </span>
                  )}
              </div>

              <Field>
                <FieldLabel htmlFor="web-search-provider">Provider</FieldLabel>
                <Select
                  items={providerItems}
                  value={provider}
                  onValueChange={(value) => {
                    if (typeof value !== 'string') return;
                    const option = WEB_SEARCH_PROVIDER_OPTIONS.find(
                      (item) => item.value === value,
                    );
                    if (!option) return;
                    setProvider(option.value);
                    setBaseUrl(option.baseUrl);
                    setApiKey('');
                    setClearApiKey(false);
                    setFormError(null);
                    setSuccess(null);
                  }}
                >
                  <SelectTrigger
                    id="web-search-provider"
                    aria-label="Web search provider"
                    title="Choose the web search provider"
                    className="h-10 w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {providerItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  Provider used by Chat&apos;s web_search tool. Switching
                  providers requires entering that provider&apos;s API key.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="web-search-base-url">Base URL</FieldLabel>
                <Input
                  id="web-search-base-url"
                  type="url"
                  className="h-10"
                  placeholder={
                    provider === 'firecrawl'
                      ? 'https://api.firecrawl.dev'
                      : 'https://api.tavily.com'
                  }
                  value={baseUrl}
                  onChange={(event) => {
                    setBaseUrl(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                />
                <FieldDescription>
                  {provider === 'firecrawl'
                    ? 'Firecrawl API root. The default is https://api.firecrawl.dev.'
                    : 'Tavily API root. The default is https://api.tavily.com.'}
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="web-search-api-key">API Key</FieldLabel>
                <Input
                  id="web-search-api-key"
                  type="password"
                  className="h-10"
                  placeholder={
                    settings.apiKeyConfigured &&
                    provider === settings.provider
                      ? 'Leave blank to keep the saved key'
                      : `Enter your ${providerLabel} API key`
                  }
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    setFormError(null);
                    setSuccess(null);
                  }}
                  autoComplete="off"
                  disabled={clearApiKey}
                />
                <FieldDescription>
                  Stored locally. Responses only ever show a masked key.
                </FieldDescription>
              </Field>

              {settings.apiKeyConfigured && provider === settings.provider && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={clearApiKey}
                    onChange={(event) => {
                      setClearApiKey(event.target.checked);
                      setFormError(null);
                      setSuccess(null);
                    }}
                    className="size-4 accent-primary"
                  />
                  Clear saved API key
                </label>
              )}

              {formError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Web Search Request Failed</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              {success && (
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>Web Search Settings</AlertTitle>
                  <AlertDescription>{success}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={saving}
                  title="Save Web Search settings"
                >
                  <SaveIcon data-icon="inline-start" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || saving}
                  title={`Test the ${providerLabel} web search connection`}
                  onClick={() => void handleTest()}
                >
                  {testing ? 'Testing…' : 'Test Connection'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

const MAX_BACKUP_FILE_BYTES = 200 * 1024 * 1024;

function formatBackupSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function BackupCard() {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);

  async function handleDownload() {
    if (downloading) {
      return;
    }
    setDownloadError(null);
    setDownloadSuccess(null);
    setDownloading(true);
    try {
      const { blob, filename } = await downloadBackup();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setDownloadSuccess(`Backup downloaded: ${filename}`);
    } catch (downloadFailure) {
      setDownloadError(errorMessage(downloadFailure));
    } finally {
      setDownloading(false);
    }
  }

  function handleFileChange(file: File | null) {
    setFileError(null);
    setRestoreError(null);
    setRestoreSuccess(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setFileError('Choose a non-empty SQLite backup file.');
      return;
    }
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setSelectedFile(null);
      setFileError('Backup file must be 200 MB or smaller.');
      return;
    }
    setSelectedFile(file);
  }

  async function handleRestore() {
    if (!selectedFile || restoring) {
      return;
    }
    setRestoreError(null);
    setRestoring(true);
    try {
      const result = await restoreBackup(selectedFile);
      setRestoreOpen(false);
      setSelectedFile(null);
      setDownloadSuccess(null);
      setRestoreSuccess(
        `Database restored. The previous database was saved as ${result.safetyBackup}. Reloading…`,
      );
      window.setTimeout(() => window.location.reload(), 1500);
    } catch (restoreFailure) {
      setRestoreError(errorMessage(restoreFailure));
    } finally {
      setRestoring(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader className="gap-1">
          <div className="flex items-center gap-2">
            <DatabaseBackupIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            <CardTitle>Backup</CardTitle>
          </div>
          <CardDescription>
            Download a complete backup of the SuperTools SQLite database or
            restore from a previous backup.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <section className="flex flex-col gap-3">
            <div>
              <h2 className="m-0 text-sm font-medium text-foreground">
                Download Backup
              </h2>
              <p className="m-0 mt-0.5 text-sm text-muted-foreground">
                Creates one consistent SQLite snapshot containing all tools,
                settings, accounts, API keys, notes, attachments, bookmarks, and
                Ask conversations.
              </p>
            </div>
            <div>
              <Button
                type="button"
                onClick={() => void handleDownload()}
                disabled={downloading}
                title="Download a consistent SQLite backup of all SuperTools data"
              >
                <DownloadIcon data-icon="inline-start" />
                {downloading ? 'Preparing…' : 'Download Backup'}
              </Button>
            </div>
            {downloadError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Download Backup</AlertTitle>
                <AlertDescription>{downloadError}</AlertDescription>
              </Alert>
            )}
            {downloadSuccess && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Backup Ready</AlertTitle>
                <AlertDescription>{downloadSuccess}</AlertDescription>
              </Alert>
            )}
          </section>

          <Separator />

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="m-0 text-sm font-medium text-foreground">
                Restore Backup
              </h2>
              <p className="m-0 mt-0.5 text-sm text-muted-foreground">
                Replace the current database with a previously downloaded
                SuperTools backup. The backup is validated before restoring,
                and the current database is saved to a local safety backup
                first.
              </p>
            </div>

            <Alert>
              <CircleAlertIcon />
              <AlertTitle>Replace All Current Data</AlertTitle>
              <AlertDescription>
                Restoring replaces all current tools, settings, credentials,
                notes, attachments, bookmarks, and Ask conversations. The app
                reloads after a successful restore.
              </AlertDescription>
            </Alert>

            <Input
              id="backup-restore-file"
              name="backupRestoreFile"
              type="file"
              title="Choose a SuperTools SQLite backup file (.db)"
              accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/octet-stream"
              disabled={restoring}
              className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
              onChange={(event) => {
                handleFileChange(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
              aria-describedby={
                fileError ? 'backup-restore-file-error' : undefined
              }
            />
            {selectedFile && (
              <p className="m-0 text-xs text-muted-foreground">
                Selected: {selectedFile.name} ·{' '}
                {formatBackupSize(selectedFile.size)}
              </p>
            )}
            {fileError && (
              <p
                id="backup-restore-file-error"
                role="alert"
                className="m-0 text-xs text-destructive"
              >
                {fileError}
              </p>
            )}
            <div>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setRestoreError(null);
                  setRestoreOpen(true);
                }}
                disabled={!selectedFile || restoring}
                title="Restore the selected SQLite backup file (replaces current data)"
              >
                <UploadIcon data-icon="inline-start" />
                Restore Backup
              </Button>
            </div>
            {restoreSuccess && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Backup Restored</AlertTitle>
                <AlertDescription>{restoreSuccess}</AlertDescription>
              </Alert>
            )}
          </section>
        </CardContent>
      </Card>

      <AlertDialog
        open={restoreOpen}
        onOpenChange={(nextOpen) => {
          if (!restoring) {
            setRestoreOpen(nextOpen);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore Backup?</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedFile
                ? `Restoring “${selectedFile.name}” will replace all current SuperTools data. A safety backup of the current database will be saved first.`
                : 'Restoring this backup will replace all current SuperTools data.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {restoreError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Restore Backup</AlertTitle>
              <AlertDescription>{restoreError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoring}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={restoring || !selectedFile}
              onClick={() => {
                void handleRestore();
              }}
            >
              {restoring ? 'Restoring…' : 'Restore Backup'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface WorldClockDraft {
  key: string;
  label: string;
  timeZone: string;
}

let worldClockDraftCounter = 0;

function makeWorldClockDraftKey(): string {
  worldClockDraftCounter += 1;
  return `world-clock-draft-${worldClockDraftCounter}`;
}

function clocksToDrafts(clocks: WorldClockInput[]): WorldClockDraft[] {
  return clocks.map((clock) => ({
    key: makeWorldClockDraftKey(),
    label: clock.label,
    timeZone: clock.timeZone,
  }));
}

function WorldClocksCard() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [savedClocks, setSavedClocks] = useState<WorldClockInput[]>([]);
  const [drafts, setDrafts] = useState<WorldClockDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [action, setAction] = useState<'save' | 'reset' | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setLoadError(null);
    getWorldClockSettings().then(
      (settings) => {
        if (cancelled) {
          return;
        }
        const clocks = settings.clocks.map((clock) => ({
          label: clock.label,
          timeZone: clock.timeZone,
        }));
        setSavedClocks(clocks);
        setDrafts(clocksToDrafts(clocks));
        setStatus('ready');
      },
      (error: unknown) => {
        if (!cancelled) {
          setLoadError(errorMessage(error));
          setStatus('error');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const timeZoneOptions = useMemo(
    () => getTimeZoneOptions(drafts.map((draft) => draft.timeZone)),
    [drafts],
  );
  const timeZoneItems = useMemo(
    () =>
      timeZoneOptions.map((timeZone) => ({
        value: timeZone,
        label: timeZone,
      })),
    [timeZoneOptions],
  );

  const normalizedDrafts = drafts.map((draft) => ({
    label: draft.label.trim(),
    timeZone: draft.timeZone,
  }));
  const hasBlankLabel = drafts.some((draft) => draft.label.trim().length === 0);
  const atLimit = drafts.length >= MAX_WORLD_CLOCKS;
  const isDirty =
    JSON.stringify(normalizedDrafts) !==
    JSON.stringify(
      savedClocks.map((clock) => ({
        label: clock.label.trim(),
        timeZone: clock.timeZone,
      })),
    );
  const isDefault =
    normalizedDrafts.length === DEFAULT_WORLD_CLOCKS.length &&
    normalizedDrafts.every((clock, index) => {
      const defaultClock = DEFAULT_WORLD_CLOCKS[index];
      return (
        defaultClock !== undefined &&
        clock.label === defaultClock.label &&
        clock.timeZone === defaultClock.timeZone
      );
    });
  const canSave =
    status === 'ready' && !saving && !hasBlankLabel && isDirty;

  function applySavedClocks(clocks: WorldClockInput[]) {
    const next = clocks.map((clock) => ({
      label: clock.label,
      timeZone: clock.timeZone,
    }));
    setSavedClocks(next);
    setDrafts(clocksToDrafts(next));
  }

  function handleAddClock() {
    if (drafts.length >= MAX_WORLD_CLOCKS) {
      return;
    }
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const timeZone =
      detected && isValidTimeZone(detected) ? detected : 'UTC';
    const label = suggestClockLabel(
      timeZone,
      drafts.map((draft) => draft.label),
    );
    setDrafts((current) =>
      current.length >= MAX_WORLD_CLOCKS
        ? current
        : [
            ...current,
            { key: makeWorldClockDraftKey(), label, timeZone },
          ],
    );
    setSaveError(null);
    setSuccess(null);
  }

  function updateDraft(
    index: number,
    changes: Partial<Pick<WorldClockDraft, 'label' | 'timeZone'>>,
  ) {
    setDrafts((current) =>
      current.map((draft, draftIndex) =>
        draftIndex === index ? { ...draft, ...changes } : draft,
      ),
    );
    setSaveError(null);
    setSuccess(null);
  }

  function removeDraft(index: number) {
    setDrafts((current) =>
      current.filter((_, draftIndex) => draftIndex !== index),
    );
    setSaveError(null);
    setSuccess(null);
  }

  async function handleSave() {
    if (!canSave) {
      return;
    }
    setSaving(true);
    setAction('save');
    setSaveError(null);
    setSuccess(null);
    try {
      const result = await updateWorldClockSettings({
        clocks: normalizedDrafts,
      });
      applySavedClocks(result.clocks);
      setSuccess('World Clocks saved.');
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
      setAction(null);
    }
  }

  async function handleReset() {
    if (saving) {
      return;
    }
    setSaving(true);
    setAction('reset');
    setSaveError(null);
    setSuccess(null);
    try {
      const result = await updateWorldClockSettings({
        clocks: DEFAULT_WORLD_CLOCKS,
      });
      applySavedClocks(result.clocks);
      setSuccess('World Clocks reset to defaults.');
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
      setAction(null);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex items-center gap-2">
          <ClockIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          <CardTitle>World Clocks</CardTitle>
        </div>
        <CardDescription>
          Choose up to {MAX_WORLD_CLOCKS} timezones to show on the Dashboard.
          Changes apply after saving.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status === 'loading' ? (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading World Clocks…</span>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load World Clocks</AlertTitle>
            <AlertDescription>
              {loadError ?? 'Unable to load world clock settings.'}
            </AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                title="Retry loading world clock settings"
                onClick={() => setReloadToken((token) => token + 1)}
              >
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-xs font-medium text-muted-foreground">
                {drafts.length} of {MAX_WORLD_CLOCKS} timezones
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={atLimit || saving}
                title={
                  atLimit
                    ? `You can configure up to ${MAX_WORLD_CLOCKS} timezones. Remove one to add another.`
                    : 'Add a timezone to the Dashboard'
                }
                onClick={handleAddClock}
              >
                <PlusIcon aria-hidden="true" className="size-4" />
                Add Timezone
              </Button>
            </div>

            {drafts.length === 0 ? (
              <p className="m-0 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-4 text-sm text-muted-foreground">
                No world clocks configured. Add up to {MAX_WORLD_CLOCKS}{' '}
                timezones to show them on the Dashboard.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {drafts.map((draft, index) => (
                  <div
                    key={draft.key}
                    className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:flex-nowrap"
                  >
                    <div className="flex min-w-0 flex-1 basis-28 flex-col gap-1.5">
                      <label
                        htmlFor={`world-clock-label-${draft.key}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Label
                      </label>
                      <Input
                        id={`world-clock-label-${draft.key}`}
                        value={draft.label}
                        maxLength={32}
                        placeholder="e.g. PST"
                        className="h-9"
                        aria-invalid={
                          draft.label.trim().length === 0 ? true : undefined
                        }
                        title="Display label shown on the clock"
                        onChange={(event) =>
                          updateDraft(index, { label: event.target.value })
                        }
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1.5">
                      <label
                        htmlFor={`world-clock-zone-${draft.key}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Time Zone
                      </label>
                      <Select
                        items={timeZoneItems}
                        value={draft.timeZone}
                        onValueChange={(value) => {
                          if (typeof value === 'string') {
                            updateDraft(index, { timeZone: value });
                          }
                        }}
                      >
                        <SelectTrigger
                          id={`world-clock-zone-${draft.key}`}
                          aria-label={`Time zone for ${draft.label.trim() || 'world clock'}`}
                          title="Select the IANA time zone"
                          className="h-9 w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {timeZoneOptions.map((timeZone) => (
                            <SelectItem key={timeZone} value={timeZone}>
                              {timeZone}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-9 shrink-0"
                      disabled={saving}
                      aria-label={`Remove ${draft.label.trim() || 'world clock'}`}
                      title={`Remove ${draft.label.trim() || 'world clock'}`}
                      onClick={() => removeDraft(index)}
                    >
                      <Trash2Icon aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {hasBlankLabel && (
              <p className="m-0 text-xs text-destructive" role="alert">
                Each world clock needs a label.
              </p>
            )}

            {saveError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save World Clocks</AlertTitle>
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>World Clocks Updated</AlertTitle>
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 max-w-lg text-xs text-muted-foreground">
                Up to {MAX_WORLD_CLOCKS} timezones. Defaults are PST, EST, GMT,
                and GMT+8.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving || isDefault}
                  title={
                    isDefault
                      ? 'World Clocks already match the defaults'
                      : 'Restore PST, EST, GMT, and GMT+8'
                  }
                  onClick={() => void handleReset()}
                >
                  {action === 'reset' ? 'Resetting…' : 'Reset to Defaults'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!canSave}
                  title={
                    hasBlankLabel
                      ? 'Each world clock needs a label'
                      : isDirty
                        ? 'Save World Clock changes'
                        : 'No changes to save'
                  }
                  onClick={() => void handleSave()}
                >
                  {action === 'save' ? (
                    'Saving…'
                  ) : (
                    <>
                      <SaveIcon aria-hidden="true" className="size-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

type ShortcutActionKey = keyof ShortcutBindings;

const SHORTCUT_ACTIONS: {
  key: ShortcutActionKey;
  label: string;
  description: string;
  icon: typeof PanelLeftIcon;
}[] = [
  {
    key: 'sidebar',
    label: 'Toggle Sidebar',
    description: 'Expand or collapse the app sidebar.',
    icon: PanelLeftIcon,
  },
  {
    key: 'theme',
    label: 'Toggle Light/Dark Mode',
    description: 'Switch between the light and dark theme.',
    icon: SunMoonIcon,
  },
  {
    key: 'commandMenu',
    label: 'Command Menu',
    description: 'Open the command menu from anywhere in the app.',
    icon: CommandIcon,
  },
];

function ShortcutsCard() {
  const {
    settings,
    status,
    error,
    reload,
    updateShortcuts,
    resetDefaults,
  } = useShortcutSettings();
  const [recording, setRecording] = useState<ShortcutActionKey | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [savingAction, setSavingAction] = useState<ShortcutActionKey | null>(
    null,
  );
  const [resetting, setResetting] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecording(null);
        setRecordError(null);
        return;
      }

      const key = normalizeShortcutKey(event.key);
      if (!key) {
        setRecordError('Use a letter, number, symbol, or F1–F12 key.');
        return;
      }
      const mac = isMacPlatform();
      const primaryPressed = mac ? event.metaKey : event.ctrlKey;
      const otherPrimaryPressed = mac ? event.ctrlKey : event.metaKey;
      if (otherPrimaryPressed) {
        setRecordError(
          `Use ${mac ? 'Cmd' : 'Ctrl'} as the primary modifier on this platform.`,
        );
        return;
      }
      if (!primaryPressed && !event.altKey) {
        setRecordError(
          `Include ${mac ? 'Cmd' : 'Ctrl'} or ${mac ? 'Option' : 'Alt'} in the shortcut.`,
        );
        return;
      }

      const binding = {
        primary: primaryPressed,
        shift: event.shiftKey,
        alt: event.altKey,
        key,
      };
      const conflict = SHORTCUT_ACTIONS.find(
        (action) =>
          action.key !== recording &&
          bindingsEqual(settings[action.key], binding),
      );
      if (conflict) {
        setRecordError(`Already used by ${conflict.label}.`);
        return;
      }

      const next: UpdateShortcutSettingsRequest = {
        sidebar: recording === 'sidebar' ? binding : settings.sidebar,
        theme: recording === 'theme' ? binding : settings.theme,
        commandMenu:
          recording === 'commandMenu' ? binding : settings.commandMenu,
      };
      const actionLabel =
        SHORTCUT_ACTIONS.find((action) => action.key === recording)?.label ??
        'Shortcut';
      setRecording(null);
      setRecordError(null);
      setSavingAction(recording);
      setGlobalError(null);
      setSuccess(null);
      void updateShortcuts(next)
        .then(() => {
          setSuccess(`${actionLabel} shortcut updated.`);
        })
        .catch((saveError: unknown) => {
          setGlobalError(errorMessage(saveError));
        })
        .finally(() => {
          setSavingAction(null);
        });
    }

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [recording, settings, updateShortcuts]);

  async function handleReset() {
    if (resetting) {
      return;
    }
    setResetting(true);
    setGlobalError(null);
    setSuccess(null);
    setRecording(null);
    setRecordError(null);
    try {
      await resetDefaults();
      setSuccess('Shortcuts reset to defaults.');
    } catch (resetError) {
      setGlobalError(errorMessage(resetError));
    } finally {
      setResetting(false);
    }
  }

  const isDefault =
    bindingsEqual(settings.sidebar, DEFAULT_SHORTCUT_BINDINGS.sidebar) &&
    bindingsEqual(settings.theme, DEFAULT_SHORTCUT_BINDINGS.theme) &&
    bindingsEqual(settings.commandMenu, DEFAULT_SHORTCUT_BINDINGS.commandMenu);

  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex items-center gap-2">
          <KeyboardIcon
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          <CardTitle>Shortcuts</CardTitle>
        </div>
        <CardDescription>
          Customize keyboard shortcuts for shell actions. Changes save
          immediately and apply across the app.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status === 'loading' ? (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading Shortcuts…</span>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Shortcuts</AlertTitle>
            <AlertDescription>
              {error ?? 'Unable to load shortcut settings.'}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={reload}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              {SHORTCUT_ACTIONS.map((action) => {
                const Icon = action.icon;
                const isRecording = recording === action.key;
                const isSaving = savingAction === action.key;
                return (
                  <div
                    key={action.key}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3',
                      isRecording && 'border-primary bg-primary/5',
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Icon
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      />
                      <div className="min-w-0">
                        <p className="m-0 text-sm font-medium text-foreground">
                          {action.label}
                        </p>
                        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                          {action.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {isRecording ? (
                        <span className="text-xs font-medium text-primary">
                          Press shortcut… (Esc to cancel)
                        </span>
                      ) : (
                        <KbdGroup
                          title={`Current shortcut for ${action.label}`}
                        >
                          {bindingParts(settings[action.key]).map(
                            (part, index) => (
                              <Kbd key={`${part}-${index}`}>{part}</Kbd>
                            ),
                          )}
                        </KbdGroup>
                      )}
                      {isRecording ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRecording(null);
                            setRecordError(null);
                          }}
                        >
                          Cancel
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={savingAction !== null || resetting}
                          title={`Change shortcut for ${action.label}`}
                          onClick={() => {
                            setRecording(action.key);
                            setRecordError(null);
                            setSuccess(null);
                            setGlobalError(null);
                          }}
                        >
                          {isSaving ? 'Saving…' : 'Change'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {recordError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Shortcut Not Saved</AlertTitle>
                <AlertDescription>{recordError}</AlertDescription>
              </Alert>
            )}

            {globalError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save Shortcuts</AlertTitle>
                <AlertDescription>{globalError}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Shortcuts Updated</AlertTitle>
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 max-w-lg text-xs text-muted-foreground">
                Shortcuts must include{' '}
                {isMacPlatform() ? 'Cmd or Option' : 'Ctrl or Alt'} and be
                unique. Browser-reserved shortcuts may still be intercepted by
                the browser.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resetting || savingAction !== null || isDefault}
                title="Restore default Sidebar, Theme, and Command Menu shortcuts"
                onClick={() => void handleReset()}
              >
                {resetting ? 'Resetting…' : 'Reset to Defaults'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const UPDATE_NOTICE_KEY = 'supertools:update-complete';

const UPDATE_PHASE_META: Record<
  UpdateInstallPhase,
  { label: string; progress: number }
> = {
  idle: { label: 'Idle', progress: 0 },
  downloading: { label: 'Downloading update package', progress: 15 },
  verifying: { label: 'Verifying SHA-256 checksum', progress: 30 },
  extracting: { label: 'Extracting update files', progress: 45 },
  installing_dependencies: {
    label: 'Installing production dependencies',
    progress: 65,
  },
  backing_up: { label: 'Backing up the database', progress: 78 },
  activating: { label: 'Installing the update', progress: 88 },
  restarting: { label: 'Restarting SuperTools', progress: 95 },
  error: { label: 'Update failed', progress: 0 },
};

function isActiveUpdatePhase(phase: UpdateInstallPhase): boolean {
  return phase !== 'idle' && phase !== 'error';
}

function formatUpdateTimestamp(value: string | null): string {
  if (!value) {
    return 'Not available';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function UpdatesCard() {
  const {
    check,
    checking,
    error: checkError,
    refresh: refreshCheck,
  } = useUpdateCheck();
  const [status, setStatus] = useState<UpdateStatusResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const [waitingRestart, setWaitingRestart] = useState(false);
  const [targetVersion, setTargetVersion] = useState<string | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(UPDATE_NOTICE_KEY);
      if (stored) {
        window.sessionStorage.removeItem(UPDATE_NOTICE_KEY);
        setReloadNotice(`SuperTools was updated to v${stored}.`);
      }
    } catch {
      // sessionStorage may be unavailable; skip the notice.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      try {
        const currentStatus = await getUpdateStatus();
        if (!cancelled) {
          setStatus(currentStatus);
          if (isActiveUpdatePhase(currentStatus.phase)) {
            setTargetVersion(currentStatus.version);
            if (currentStatus.phase === 'restarting') {
              setWaitingRestart(true);
            } else {
              setPolling(true);
            }
          }
        }
      } catch {
        // Update status is optional; the shared check drives the screen.
      }
    }
    void initialize();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!polling) {
      return;
    }
    let cancelled = false;
    async function pollStatus() {
      try {
        const next = await getUpdateStatus();
        if (cancelled) {
          return;
        }
        setStatus(next);
        if (next.phase === 'error') {
          setPolling(false);
          setInstallError(next.error ?? next.message);
        } else if (next.phase === 'restarting') {
          setPolling(false);
          setWaitingRestart(true);
        }
      } catch {
        if (cancelled) {
          return;
        }
        setPolling(false);
        setWaitingRestart(true);
      }
    }
    const timer = window.setInterval(() => void pollStatus(), 800);
    void pollStatus();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [polling]);

  useEffect(() => {
    if (!waitingRestart || !targetVersion) {
      return;
    }
    let cancelled = false;
    const startedAt = Date.now();
    async function checkHealth() {
      if (Date.now() - startedAt > 90_000) {
        if (!cancelled) {
          setWaitingRestart(false);
          setInstallError(
            'SuperTools did not come back after restarting. Check the update logs in the app data folder and start the app again.',
          );
        }
        return;
      }
      try {
        const response = await fetch('/api/health', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          return;
        }
        const body = (await response.json().catch(() => null)) as {
          status?: unknown;
          version?: unknown;
        } | null;
        if (
          !body ||
          body.status !== 'ok' ||
          typeof body.version !== 'string'
        ) {
          return;
        }
        if (body.version === targetVersion) {
          try {
            window.sessionStorage.setItem(UPDATE_NOTICE_KEY, body.version);
          } catch {
            // Reload still works without the notice.
          }
          window.location.reload();
          return;
        }
        if (Date.now() - startedAt > 12_000 && !cancelled) {
          setWaitingRestart(false);
          setInstallError(
            `Update to v${targetVersion} did not start. SuperTools is running v${body.version} again. Check the update logs in the app data folder.`,
          );
        }
      } catch {
        // The server is restarting; keep polling until it responds.
      }
    }
    const timer = window.setInterval(() => void checkHealth(), 1000);
    void checkHealth();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waitingRestart, targetVersion]);

  async function handleStartUpdate() {
    if (!check?.release || starting) {
      return;
    }
    const version = check.release.version;
    setStarting(true);
    setInstallError(null);
    setConfirmOpen(false);
    try {
      await startUpdateInstall(version);
      setTargetVersion(version);
      setStatus({
        phase: 'downloading',
        version,
        message: `Downloading SuperTools v${version}…`,
        error: null,
        backupFile: null,
        updatedAt: new Date().toISOString(),
      });
      setPolling(true);
    } catch (failure) {
      setInstallError(errorMessage(failure));
    } finally {
      setStarting(false);
    }
  }

  const installActive =
    starting ||
    polling ||
    waitingRestart ||
    (status !== null && isActiveUpdatePhase(status.phase));
  const release = check?.updateAvailable ? check.release : null;
  const phaseMeta = status ? UPDATE_PHASE_META[status.phase] : null;
  const updateErrorText =
    installError ??
    (status?.phase === 'error'
      ? status.error ?? status.message
      : null);

  return (
    <>
      <Card>
        <CardHeader className="gap-1">
          <div className="flex items-center gap-2">
            <CloudDownloadIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            <CardTitle>App Update</CardTitle>
          </div>
          <CardDescription>
            Check GitHub Releases for a newer version of SuperTools. Updates
            download, verify, back up your database, and restart only after you
            confirm.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {reloadNotice && (
            <Alert>
              <CircleCheckIcon />
              <AlertTitle>App Updated</AlertTitle>
              <AlertDescription>{reloadNotice}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
            <div>
              <p className="m-0 text-xs uppercase tracking-wide text-muted-foreground">
                Installed Version
              </p>
              <p className="m-0 mt-0.5 font-mono text-base font-semibold text-foreground">
                {check ? `v${check.currentVersion}` : '…'}
              </p>
              {check && (
                <p className="m-0 mt-1 text-xs text-muted-foreground">
                  Last checked {formatUpdateTimestamp(check.checkedAt)}
                  {check.cached ? ' (cached)' : ''}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={checking || installActive}
              title="Check GitHub Releases for a newer SuperTools version"
              onClick={() => void refreshCheck(true)}
            >
              <RefreshCwIcon
                data-icon="inline-start"
                className={checking ? 'animate-spin' : undefined}
              />
              {checking ? 'Checking…' : 'Check for Updates'}
            </Button>
          </div>

          {checkError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Check for Updates</AlertTitle>
              <AlertDescription>{checkError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={checking}
                  onClick={() => void refreshCheck(true)}
                >
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          )}

          {!checkError && checking && !check && (
            <div role="status" className="flex flex-col gap-3">
              <span className="sr-only">Checking for updates…</span>
              <Skeleton className="h-24 w-full" />
            </div>
          )}

          {updateErrorText && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Update Failed</AlertTitle>
              <AlertDescription>{updateErrorText}</AlertDescription>
            </Alert>
          )}

          {status && phaseMeta && isActiveUpdatePhase(status.phase) && (
            <section className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 flex items-center gap-2 text-sm font-medium text-foreground">
                  <LoaderCircleIcon
                    aria-hidden="true"
                    className="size-4 animate-spin text-primary"
                  />
                  {phaseMeta.label}
                  {status.version ? ` v${status.version}` : ''}
                </p>
                <span className="text-xs text-muted-foreground">
                  {phaseMeta.progress}%
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Update progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={phaseMeta.progress}
              >
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${phaseMeta.progress}%` }}
                />
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                {waitingRestart
                  ? 'Restarting SuperTools and waiting for the server to come back…'
                  : status.message}
              </p>
              {status.backupFile && (
                <p className="m-0 text-xs text-muted-foreground">
                  Pre-update backup: {status.backupFile}
                </p>
              )}
            </section>
          )}

          {!checkError && !checking && check && !check.updateAvailable && (
            check.latestVersion === null ? (
              <Alert>
                <CircleAlertIcon />
                <AlertTitle>No Releases Published</AlertTitle>
                <AlertDescription>
                  No GitHub Releases have been published for
                  keithkeekw/SuperTools yet.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert>
                <CircleCheckIcon />
                <AlertTitle>Up to Date</AlertTitle>
                <AlertDescription>
                  SuperTools v{check.currentVersion} is the latest available
                  version.
                </AlertDescription>
              </Alert>
            )
          )}

          {!checkError && !checking && release && (
            <section className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="m-0 text-sm font-semibold text-foreground">
                    SuperTools v{release.version} is available
                  </p>
                  <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                    Published {formatUpdateTimestamp(release.publishedAt)}
                  </p>
                </div>
                <a
                  href={release.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open the v${release.version} release page on GitHub in a new tab`}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  View on GitHub
                  <ExternalLinkIcon data-icon="inline-end" />
                </a>
              </div>

              <div>
                <p className="m-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Release Notes
                </p>
                <div className="mt-1 max-h-56 overflow-y-auto rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
                  {release.notes.trim().length > 0 ? (
                    <MarkdownContent content={release.notes} />
                  ) : (
                    <p className="m-0 text-muted-foreground">
                      No release notes were provided.
                    </p>
                  )}
                </div>
              </div>

              {!release.assetName && (
                <Alert>
                  <CircleAlertIcon />
                  <AlertTitle>Manual Update Required</AlertTitle>
                  <AlertDescription>
                    This release does not include the{' '}
                    supertools-{release.version}.zip update package, so it
                    cannot be installed from the app. Download it from GitHub
                    instead.
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  disabled={installActive || !release.assetName}
                  title={`Download, verify, and install SuperTools v${release.version}`}
                  onClick={() => setConfirmOpen(true)}
                >
                  <CloudDownloadIcon data-icon="inline-start" />
                  {installActive ? 'Updating…' : 'Update Now'}
                </Button>
              </div>
            </section>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!starting) {
            setConfirmOpen(nextOpen);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {release
                ? `Update to v${release.version}?`
                : 'Update SuperTools?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              SuperTools will download the release from GitHub, verify its
              SHA-256 checksum, install production dependencies, back up your
              database, and restart the app. This page reloads automatically
              when the new version is ready. Your data stays in the same data
              folder.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={starting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={starting || !release}
              onClick={() => {
                void handleStartUpdate();
              }}
            >
              {starting ? 'Starting…' : 'Update and Restart'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type SettingsTab =
  | 'my-settings'
  | 'apps'
  | 'ai'
  | 'backup'
  | 'shortcuts'
  | 'updates'
  | 'world-clocks';

function parseSettingsTab(value: string | null): SettingsTab {
  return value === 'ai' ||
    value === 'apps' ||
    value === 'backup' ||
    value === 'shortcuts' ||
    value === 'updates' ||
    value === 'world-clocks'
    ? value
    : 'my-settings';
}

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const activeTab = parseSettingsTab(searchParams.get('tab'));

  function openSettingsTab(tab: SettingsTab) {
    if (tab === 'my-settings') {
      navigate('/settings');
    } else {
      navigate(`/settings?tab=${tab}`);
    }
  }

  useRegisterScreenCommands(
    'settings',
    useMemo<ScreenCommand[]>(
      () => [
        {
          id: 'settings-tab-my-settings',
          group: 'Settings',
          label: 'My Settings',
          description: 'Change the admin password',
          icon: KeyRoundIcon,
          keywords: ['password', 'account', 'credentials'],
          run: () => openSettingsTab('my-settings'),
        },
        {
          id: 'settings-tab-apps',
          group: 'Settings',
          label: 'Apps',
          description: 'Enable, disable, and reorder apps',
          icon: PackageIcon,
          keywords: ['tools', 'visibility', 'order'],
          run: () => openSettingsTab('apps'),
        },
        {
          id: 'settings-tab-ai',
          group: 'Settings',
          label: 'AI',
          description: 'Configure chat provider, embeddings, and DeepSeek',
          icon: SparklesIcon,
          keywords: [
            'embedding',
            'openai',
            'deepseek',
            'chat',
            'models',
          ],
          run: () => openSettingsTab('ai'),
        },
        {
          id: 'settings-tab-shortcuts',
          group: 'Settings',
          label: 'Shortcuts',
          description: 'Customize keyboard shortcuts',
          icon: KeyboardIcon,
          keywords: ['keyboard', 'hotkeys', 'keys'],
          run: () => openSettingsTab('shortcuts'),
        },
        {
          id: 'settings-tab-world-clocks',
          group: 'Settings',
          label: 'World Clocks',
          description: 'Choose up to 5 timezones for the Dashboard',
          icon: ClockIcon,
          keywords: ['time', 'timezone', 'clocks', 'pst', 'est', 'gmt'],
          run: () => openSettingsTab('world-clocks'),
        },
        {
          id: 'settings-tab-updates',
          group: 'Settings',
          label: 'Updates',
          description: 'Check for and install app updates',
          icon: CloudDownloadIcon,
          keywords: ['github', 'release', 'version', 'upgrade'],
          run: () => openSettingsTab('updates'),
        },
        {
          id: 'settings-tab-backup',
          group: 'Settings',
          label: 'Backup',
          description: 'Download or restore a SQLite database backup',
          icon: DatabaseBackupIcon,
          keywords: ['restore', 'download', 'database', 'sqlite'],
          run: () => openSettingsTab('backup'),
        },
      ],
      [navigate],
    ),
  );

  function handleTabChange(value: string) {
    const tab = parseSettingsTab(value);
    const next = new URLSearchParams(searchParams);
    if (tab === 'my-settings') {
      next.delete('tab');
    } else {
      next.set('tab', tab);
    }
    setSearchParams(next, { replace: true });
  }

  return (
    <section>
      <header className="mb-6">
        <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Manage your account and workspace preferences.
        </p>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="max-w-2xl gap-5"
      >
        <TabsList className="h-9 w-full max-w-2xl overflow-x-auto p-1">
          <TabsTrigger
            value="my-settings"
            className="px-3"
            title="Change the admin password"
          >
            My Settings
          </TabsTrigger>
          <TabsTrigger
            value="apps"
            className="px-3"
            title="Enable, disable, and reorder apps"
          >
            Apps
          </TabsTrigger>
          <TabsTrigger
            value="ai"
            className="px-3"
            title="Configure chat provider, embeddings, and DeepSeek"
          >
            AI
          </TabsTrigger>
          <TabsTrigger
            value="shortcuts"
            className="px-3"
            title="Customize keyboard shortcuts"
          >
            Shortcuts
          </TabsTrigger>
          <TabsTrigger
            value="world-clocks"
            className="px-3"
            title="Choose up to 5 timezones for the Dashboard"
          >
            World Clocks
          </TabsTrigger>
          <TabsTrigger
            value="updates"
            className="px-3"
            title="Check for and install app updates"
          >
            Updates
          </TabsTrigger>
          <TabsTrigger
            value="backup"
            className="px-3"
            title="Download or restore a database backup"
          >
            Backup
          </TabsTrigger>
        </TabsList>
        <TabsContent value="my-settings" className="flex flex-col gap-4">
          <ChangePasswordCard />
          <LoginBackgroundCard />
        </TabsContent>
        <TabsContent value="apps">
          <AppsSettingsCard />
        </TabsContent>
        <TabsContent value="ai" className="flex flex-col gap-4">
          <ChatProviderCard />
          <AiSettingsCard />
          <DeepSeekSettingsCard />
          <WebSearchSettingsCard />
        </TabsContent>
        <TabsContent value="shortcuts">
          <ShortcutsCard />
        </TabsContent>
        <TabsContent value="world-clocks">
          <WorldClocksCard />
        </TabsContent>
        <TabsContent value="updates">
          <UpdatesCard />
        </TabsContent>
        <TabsContent value="backup">
          <BackupCard />
        </TabsContent>
      </Tabs>
    </section>
  );
}
