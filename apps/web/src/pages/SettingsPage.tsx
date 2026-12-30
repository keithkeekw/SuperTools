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
  UpdateShortcutSettingsRequest,
  UpdateStatusResponse,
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
  CloudDownloadIcon,
  CommandIcon,
  DatabaseBackupIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GripVerticalIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  PackageIcon,
  PanelLeftIcon,
  RefreshCwIcon,
  SaveIcon,
  SparklesIcon,
  SunMoonIcon,
  UploadIcon,
} from 'lucide-react';
import {
  ApiError,
  changeAdminPassword,
  downloadBackup,
  getAiChatSettings,
  getAiSettings,
  getDeepSeekSettings,
  getUpdateStatus,
  reembedAllNotes,
  restoreBackup,
  retrieveAiModels,
  startUpdateInstall,
  testAiChatSettings,
  testAiSettings,
  testDeepSeekSettings,
  updateAiChatSettings,
  updateAiSettings,
  updateDeepSeekSettings,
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
import { useAppSettings } from '@/settings/AppSettingsContext';
import {
  DEFAULT_SHORTCUT_BINDINGS,
  useShortcutSettings,
} from '@/settings/ShortcutSettingsContext';
import { useUpdateCheck } from '@/settings/UpdateCheckContext';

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
  retrieving: boolean;
  retrieveError: string | null;
  canRetrieve: boolean;
  onRetrieve: () => void;
}) {
  const selectedValue = models.includes(value) ? value : undefined;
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
      {retrieveError ? (
        <FieldError>{retrieveError}</FieldError>
      ) : (
        <FieldDescription>{description}</FieldDescription>
      )}
      {models.length > 0 && (
        <Select
          items={models.map((model) => ({ value: model, label: model }))}
          value={selectedValue}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onChange(next);
            }
          }}
        >
          <SelectTrigger
            aria-label={`Select ${label}`}
            title={`Choose ${label} from the retrieved models`}
            className="h-9 w-full"
          >
            <SelectValue
              placeholder={`Select from ${models.length} retrieved model${
                models.length === 1 ? '' : 's'
              }`}
            />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model} value={model}>
                {model}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
          Select which AI provider Ask uses for employee note conversations.
          Ask also requires the embeddings provider below for RAG retrieval.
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
                  OpenAI-compatible uses its own Base URL, API key, and chat
                  model, separate from embeddings.
                </FieldDescription>
              </Field>

              {provider === 'deepseek' ? (
                <Alert>
                  <CircleAlertIcon />
                  <AlertTitle>Using DeepSeek</AlertTitle>
                  <AlertDescription>
                    {settings.deepseekConfigured
                      ? 'Ask will use the Base URL, API key, and model from the DeepSeek card below.'
                      : 'DeepSeek is not configured yet. Save the DeepSeek card below before using Ask.'}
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
                    description="Model used for Ask responses and follow-up suggestions."
                    placeholder="gpt-4o-mini"
                    value={openaiChatModel}
                    onChange={(value) => {
                      setOpenaiChatModel(value);
                      setFormError(null);
                      setSuccess(null);
                    }}
                    models={modelRetrieval.models}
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
                description="Changing the model makes existing embeddings incompatible; notes are marked as needing re-embed. Use Re-embed All Notes after changing models."
                placeholder="text-embedding-3-small"
                value={embeddingModel}
                onChange={(value) => {
                  setEmbeddingModel(value);
                  setFormError(null);
                  setSuccess(null);
                }}
                models={modelRetrieval.models}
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
          Configure DeepSeek API access for AI features. The API key is stored
          locally in SQLite and is never shown again after saving.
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
                label="Model"
                description="DeepSeek chat model, for example deepseek-chat or deepseek-reasoner."
                placeholder="deepseek-chat"
                value={model}
                onChange={(value) => {
                  setModel(value);
                  setFormError(null);
                  setSuccess(null);
                }}
                models={modelRetrieval.models}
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
                <div className="mt-1 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
                  {release.notes.trim().length > 0
                    ? release.notes
                    : 'No release notes were provided.'}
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
  | 'updates';

function parseSettingsTab(value: string | null): SettingsTab {
  return value === 'ai' ||
    value === 'apps' ||
    value === 'backup' ||
    value === 'shortcuts' ||
    value === 'updates'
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
        <TabsList className="h-9 w-full max-w-xl p-1">
          <TabsTrigger
            value="my-settings"
            className="px-4"
            title="Change the admin password"
          >
            My Settings
          </TabsTrigger>
          <TabsTrigger
            value="apps"
            className="px-4"
            title="Enable, disable, and reorder apps"
          >
            Apps
          </TabsTrigger>
          <TabsTrigger
            value="ai"
            className="px-4"
            title="Configure chat provider, embeddings, and DeepSeek"
          >
            AI
          </TabsTrigger>
          <TabsTrigger
            value="shortcuts"
            className="px-4"
            title="Customize keyboard shortcuts"
          >
            Shortcuts
          </TabsTrigger>
          <TabsTrigger
            value="updates"
            className="px-4"
            title="Check for and install app updates"
          >
            Updates
          </TabsTrigger>
          <TabsTrigger
            value="backup"
            className="px-4"
            title="Download or restore a database backup"
          >
            Backup
          </TabsTrigger>
        </TabsList>
        <TabsContent value="my-settings">
          <ChangePasswordCard />
        </TabsContent>
        <TabsContent value="apps">
          <AppsSettingsCard />
        </TabsContent>
        <TabsContent value="ai" className="flex flex-col gap-4">
          <ChatProviderCard />
          <AiSettingsCard />
          <DeepSeekSettingsCard />
        </TabsContent>
        <TabsContent value="shortcuts">
          <ShortcutsCard />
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
