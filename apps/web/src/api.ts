import type {
  AiChatSettings,
  AiSettings,
  AppSetting,
  AppSettingsResponse,
  AskStreamEvent,
  AskThread,
  AskThreadSummary,
  Bookmark,
  BookmarkCategory,
  BookmarkType,
  BulkImportEmployeeError,
  BulkImportEmployeesResponse,
  AddChatAttachmentRequest,
  ApproveChatPlanRequest,
  ChangePasswordRequest,
  ChangePasswordResponse,
  ChatAttachment,
  ChatCheckpoint,
  ChatMessageRequest,
  ChatStreamEvent,
  ChatThread,
  ChatThreadSummary,
  CreateAskThreadRequest,
  CreateBookmarkCategoryRequest,
  CreateChatCheckpointRequest,
  CreateChatThreadRequest,
  CreateBookmarkRequest,
  CreateBookmarkTypeRequest,
  CreateEmployeeRequest,
  CreateEmsNoteRequest,
  CreateNoteRequest,
  CreateTodoRequest,
  CreateVaultFolderRequest,
  DeepSeekSettings,
  EditChatMessageRequest,
  EmsDepartment,
  EmsNote,
  EmsNoteType,
  EmsTeam,
  Employee,
  ExportEmsNotesRequest,
  ExportNoteRequest,
  HealthResponse,
  Note,
  Project,
  ProjectDetail,
  ProjectMilestone,
  ProjectNote,
  ProjectTask,
  ProjectAskMessageRequest,
  ProjectAskStreamEvent,
  ProjectAskThread,
  ProjectAskThreadSummary,
  CreateProjectAskThreadRequest,
  CreateProjectMilestoneRequest,
  CreateProjectNoteRequest,
  CreateProjectRequest,
  CreateProjectTaskRequest,
  UpdateProjectMilestoneRequest,
  UpdateProjectNoteRequest,
  UpdateProjectRequest,
  UpdateProjectTaskRequest,
  ReembedAllResponse,
  ReorderTodosRequest,
  RestoreBackupResponse,
  RetrieveAiModelsRequest,
  RetrieveAiModelsResponse,
  ShortcutSettings,
  UpdateCheckResponse,
  UpdateInstallRequest,
  UpdateInstallStartResponse,
  UpdateShortcutSettingsRequest,
  UpdateStatusResponse,
  SemanticSearchRequest,
  SemanticSearchResponse,
  TestAiChatSettingsRequest,
  TestAiChatSettingsResponse,
  TestAiSettingsRequest,
  TestAiSettingsResponse,
  TestDeepSeekSettingsRequest,
  TestDeepSeekSettingsResponse,
  TestWebSearchSettingsRequest,
  TestWebSearchSettingsResponse,
  Todo,
  UpdateChatThreadRequest,
  UpdateWebSearchSettingsRequest,
  WebSearchSettings,
  ToolSummary,
  UpdateAiChatSettingsRequest,
  UpdateAiSettingsRequest,
  UpdateAppSettingRequest,
  UpdateDeepSeekSettingsRequest,
  UpdateBookmarkRequest,
  UpdateEmployeeRequest,
  UpdateEmsNoteRequest,
  UpdateNoteRequest,
  UpdateTodoRequest,
  UpdateVaultFileRequest,
  UpdateVaultFolderRequest,
  UpdateWorldClockSettingsRequest,
  UploadVaultFileRequest,
  VaultFile,
  VaultFolder,
  VaultTag,
  VerifyCredentialsRequest,
  VerifyCredentialsResponse,
  ReorderAppSettingsRequest,
  WorldClockSettings,
  LoginBackgroundSettings,
} from '@supertools/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly errors?: BulkImportEmployeeError[];

  constructor(status: number, message: string, errors?: BulkImportEmployeeError[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...init, headers });
  let body: unknown = null;

  if ((response.headers.get('content-type') ?? '').includes('application/json')) {
    body = await response.json().catch(() => null);
  }

  if (!response.ok) {
    let message = `Request failed: ${response.status} ${response.statusText}`;
    let errors: BulkImportEmployeeError[] | undefined;
    if (body && typeof body === 'object') {
      if ('message' in body && typeof (body as { message?: unknown }).message === 'string') {
        message = (body as { message: string }).message;
      }
      if ('errors' in body && Array.isArray((body as { errors?: unknown }).errors)) {
        const parsed = (body as { errors: unknown[] }).errors
          .filter(
            (item): item is BulkImportEmployeeError =>
              typeof item === 'object' &&
              item !== null &&
              'row' in item &&
              typeof (item as { row?: unknown }).row === 'number' &&
              'message' in item &&
              typeof (item as { message?: unknown }).message === 'string',
          )
          .map((item) => ({ row: item.row, message: item.message }));
        if (parsed.length > 0) {
          errors = parsed;
        }
      }
    }
    throw new ApiError(response.status, message, errors);
  }

  return body as T;
}

async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  let message = `Request failed: ${response.status} ${response.statusText}`;
  if (
    body &&
    typeof body === 'object' &&
    'message' in body &&
    typeof (body as { message?: unknown }).message === 'string'
  ) {
    message = (body as { message: string }).message;
  }
  return new ApiError(response.status, message);
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}

export function getTools(): Promise<ToolSummary[]> {
  return requestJson<ToolSummary[]>('/api/tools');
}

export function verifyCredentials(
  username: string,
  password: string,
): Promise<VerifyCredentialsResponse> {
  const payload: VerifyCredentialsRequest = { username, password };
  return requestJson<VerifyCredentialsResponse>('/api/auth/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResponse> {
  const payload: ChangePasswordRequest = { currentPassword, newPassword };
  return requestJson<ChangePasswordResponse>('/api/settings/password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getShortcutSettings(): Promise<ShortcutSettings> {
  return requestJson<ShortcutSettings>('/api/settings/shortcuts');
}

export function getLoginBackgroundSettings(): Promise<LoginBackgroundSettings> {
  return requestJson<LoginBackgroundSettings>('/api/settings/login-background');
}

export function updateLoginBackground(
  dataBase64: string,
): Promise<LoginBackgroundSettings> {
  return requestJson<LoginBackgroundSettings>('/api/settings/login-background', {
    method: 'PUT',
    body: JSON.stringify({ dataBase64 }),
  });
}

export function resetLoginBackground(): Promise<LoginBackgroundSettings> {
  return requestJson<LoginBackgroundSettings>('/api/settings/login-background', {
    method: 'DELETE',
  });
}

export function getWorldClockSettings(): Promise<WorldClockSettings> {
  return requestJson<WorldClockSettings>('/api/settings/world-clocks');
}

export function updateWorldClockSettings(
  input: UpdateWorldClockSettingsRequest,
): Promise<WorldClockSettings> {
  return requestJson<WorldClockSettings>('/api/settings/world-clocks', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function updateShortcutSettings(
  input: UpdateShortcutSettingsRequest,
): Promise<ShortcutSettings> {
  return requestJson<ShortcutSettings>('/api/settings/shortcuts', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function checkForUpdates(force = false): Promise<UpdateCheckResponse> {
  return requestJson<UpdateCheckResponse>(
    `/api/updates/check${force ? '?force=1' : ''}`,
  );
}

export function startUpdateInstall(
  version: string,
): Promise<UpdateInstallStartResponse> {
  const payload: UpdateInstallRequest = { version };
  return requestJson<UpdateInstallStartResponse>('/api/updates/install', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getUpdateStatus(): Promise<UpdateStatusResponse> {
  return requestJson<UpdateStatusResponse>('/api/updates/status');
}

export async function downloadBackup(): Promise<{
  blob: Blob;
  filename: string;
}> {
  const response = await fetch('/api/settings/backup', {
    headers: { Accept: 'application/vnd.sqlite3, application/octet-stream' },
  });
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const filenameMatch = /filename="([^"]+)"/.exec(disposition);
  return {
    blob: await response.blob(),
    filename: filenameMatch?.[1] ?? 'supertools-backup.db',
  };
}

export async function restoreBackup(file: File): Promise<RestoreBackupResponse> {
  const response = await fetch('/api/settings/restore', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/octet-stream',
    },
    body: await file.arrayBuffer(),
  });
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  return (await response.json()) as RestoreBackupResponse;
}

export function getAppSettings(): Promise<AppSettingsResponse> {
  return requestJson<AppSettingsResponse>('/api/settings/apps');
}

export function updateAppSettingsOrder(ids: string[]): Promise<AppSettingsResponse> {
  const payload: ReorderAppSettingsRequest = { ids };
  return requestJson<AppSettingsResponse>('/api/settings/apps/order', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function updateAppSetting(toolId: string, enabled: boolean): Promise<AppSetting> {
  const payload: UpdateAppSettingRequest = { enabled };
  return requestJson<AppSetting>(`/api/settings/apps/${encodeURIComponent(toolId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function getTodos(emsNoteId?: string): Promise<Todo[]> {
  const query =
    typeof emsNoteId === 'string' && emsNoteId.length > 0
      ? `?emsNoteId=${encodeURIComponent(emsNoteId)}`
      : '';
  return requestJson<Todo[]>(`/api/tools/todos${query}`);
}

export function createTodo(input: CreateTodoRequest): Promise<Todo> {
  return requestJson<Todo>('/api/tools/todos', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateTodo(id: string, input: UpdateTodoRequest): Promise<Todo> {
  return requestJson<Todo>(`/api/tools/todos/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteTodo(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/todos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function reorderTodos(ids: string[]): Promise<Todo[]> {
  const payload: ReorderTodosRequest = { ids };
  return requestJson<Todo[]>('/api/tools/todos/reorder', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function getNotes(): Promise<Note[]> {
  return requestJson<Note[]>('/api/tools/notes');
}

export function createNote(input: CreateNoteRequest = {}): Promise<Note> {
  return requestJson<Note>('/api/tools/notes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateNote(id: string, input: UpdateNoteRequest): Promise<Note> {
  return requestJson<Note>(`/api/tools/notes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteNote(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

function fileNameFromDisposition(
  disposition: string,
  fallback: string,
): string {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // Fall back to the plain filename parameter below.
    }
  }
  const plain = /filename="([^"]+)"/i.exec(disposition);
  return plain?.[1] ?? fallback;
}

export async function exportNote(
  noteId: string,
  input: ExportNoteRequest,
): Promise<{ blob: Blob; fileName: string }> {
  const response = await fetch(
    `/api/tools/notes/${encodeURIComponent(noteId)}/export`,
    {
      method: 'POST',
      headers: {
        Accept: '*/*',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const fileName = fileNameFromDisposition(
    disposition,
    `notes-note.${input.format}`,
  );
  const blob = await response.blob();
  return { blob, fileName };
}

export function getBookmarks(): Promise<Bookmark[]> {
  return requestJson<Bookmark[]>('/api/tools/bookmarks');
}

export function createBookmark(input: CreateBookmarkRequest): Promise<Bookmark> {
  return requestJson<Bookmark>('/api/tools/bookmarks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateBookmark(
  id: string,
  input: UpdateBookmarkRequest,
): Promise<Bookmark> {
  return requestJson<Bookmark>(`/api/tools/bookmarks/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function deleteBookmark(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/bookmarks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function getBookmarkCategories(): Promise<BookmarkCategory[]> {
  return requestJson<BookmarkCategory[]>('/api/tools/bookmarks/categories');
}

export function createBookmarkCategory(
  name: string,
): Promise<BookmarkCategory> {
  const payload: CreateBookmarkCategoryRequest = { name };
  return requestJson<BookmarkCategory>('/api/tools/bookmarks/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteBookmarkCategory(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/bookmarks/categories/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getBookmarkTypes(): Promise<BookmarkType[]> {
  return requestJson<BookmarkType[]>('/api/tools/bookmarks/types');
}

export function createBookmarkType(name: string): Promise<BookmarkType> {
  const payload: CreateBookmarkTypeRequest = { name };
  return requestJson<BookmarkType>('/api/tools/bookmarks/types', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteBookmarkType(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/bookmarks/types/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getWebSearchSettings(): Promise<WebSearchSettings> {
  return requestJson<WebSearchSettings>('/api/ai/web-search/settings');
}

export function updateWebSearchSettings(
  input: UpdateWebSearchSettingsRequest,
): Promise<WebSearchSettings> {
  return requestJson<WebSearchSettings>('/api/ai/web-search/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function testWebSearchSettings(
  input: TestWebSearchSettingsRequest,
): Promise<TestWebSearchSettingsResponse> {
  return requestJson<TestWebSearchSettingsResponse>('/api/ai/web-search/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getChatThreads(): Promise<ChatThreadSummary[]> {
  return requestJson<ChatThreadSummary[]>('/api/tools/chat/threads');
}

export function createChatThread(
  input: CreateChatThreadRequest = {},
): Promise<ChatThreadSummary> {
  return requestJson<ChatThreadSummary>('/api/tools/chat/threads', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getChatThread(id: string): Promise<ChatThread> {
  return requestJson<ChatThread>(
    `/api/tools/chat/threads/${encodeURIComponent(id)}`,
  );
}

export function updateChatThread(
  id: string,
  input: UpdateChatThreadRequest,
): Promise<ChatThreadSummary> {
  return requestJson<ChatThreadSummary>(
    `/api/tools/chat/threads/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteChatThread(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/chat/threads/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function uploadChatAttachment(
  threadId: string,
  input: AddChatAttachmentRequest,
): Promise<ChatAttachment> {
  return requestJson<ChatAttachment>(
    `/api/tools/chat/threads/${encodeURIComponent(threadId)}/attachments`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function deleteChatAttachment(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/chat/attachments/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function createChatCheckpoint(
  threadId: string,
  messageId: string,
  input: CreateChatCheckpointRequest = {},
): Promise<ChatCheckpoint> {
  return requestJson<ChatCheckpoint>(
    `/api/tools/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/checkpoints`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function restoreChatCheckpoint(id: string): Promise<ChatThread> {
  return requestJson<ChatThread>(
    `/api/tools/chat/checkpoints/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  );
}

export function branchChatCheckpoint(id: string): Promise<ChatThread> {
  return requestJson<ChatThread>(
    `/api/tools/chat/checkpoints/${encodeURIComponent(id)}/branch`,
    { method: 'POST' },
  );
}

async function streamChatEvents(
  path: string,
  payload: unknown,
  options: {
    signal?: AbortSignal;
    onEvent: (event: ChatStreamEvent) => void;
  },
): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  if (!response.body) {
    throw new ApiError(502, 'The Chat response stream was empty.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const processBlock = (block: string) => {
    for (const rawLine of block.split('\n')) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data.length === 0) continue;
      try {
        options.onEvent(JSON.parse(data) as ChatStreamEvent);
      } catch {
        // Ignore malformed stream events.
      }
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        processBlock(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim().length > 0) {
      processBlock(buffer);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation errors.
    }
  }
}

export function streamChatMessage(
  threadId: string,
  input: ChatMessageRequest,
  options: { signal?: AbortSignal; onEvent: (event: ChatStreamEvent) => void },
): Promise<void> {
  return streamChatEvents(
    `/api/tools/chat/threads/${encodeURIComponent(threadId)}/messages`,
    input,
    options,
  );
}

export function streamEditChatMessage(
  threadId: string,
  messageId: string,
  input: EditChatMessageRequest,
  options: { signal?: AbortSignal; onEvent: (event: ChatStreamEvent) => void },
): Promise<void> {
  return streamChatEvents(
    `/api/tools/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/edit`,
    input,
    options,
  );
}

export function streamApproveChatPlan(
  threadId: string,
  messageId: string,
  input: ApproveChatPlanRequest,
  options: { signal?: AbortSignal; onEvent: (event: ChatStreamEvent) => void },
): Promise<void> {
  return streamChatEvents(
    `/api/tools/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/approve`,
    input,
    options,
  );
}

export function getVaultFiles(): Promise<VaultFile[]> {
  return requestJson<VaultFile[]>('/api/tools/vault/files');
}

export function uploadVaultFile(
  input: UploadVaultFileRequest,
): Promise<VaultFile> {
  return requestJson<VaultFile>('/api/tools/vault/files', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateVaultFile(
  id: string,
  input: UpdateVaultFileRequest,
): Promise<VaultFile> {
  return requestJson<VaultFile>(
    `/api/tools/vault/files/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteVaultFile(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/vault/files/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getVaultFolders(): Promise<VaultFolder[]> {
  return requestJson<VaultFolder[]>('/api/tools/vault/folders');
}

export function createVaultFolder(
  input: CreateVaultFolderRequest,
): Promise<VaultFolder> {
  return requestJson<VaultFolder>('/api/tools/vault/folders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateVaultFolder(
  id: string,
  input: UpdateVaultFolderRequest,
): Promise<VaultFolder> {
  return requestJson<VaultFolder>(
    `/api/tools/vault/folders/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteVaultFolder(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/vault/folders/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getVaultTags(): Promise<VaultTag[]> {
  return requestJson<VaultTag[]>('/api/tools/vault/tags');
}

export function renameVaultTag(id: string, name: string): Promise<VaultTag> {
  return requestJson<VaultTag>(
    `/api/tools/vault/tags/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    },
  );
}

export function deleteVaultTag(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/vault/tags/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getEmsEmployees(): Promise<Employee[]> {
  return requestJson<Employee[]>('/api/tools/ems/employees');
}

export function getEmsEmployee(id: string): Promise<Employee> {
  return requestJson<Employee>(`/api/tools/ems/employees/${encodeURIComponent(id)}`);
}

export function createEmsEmployee(input: CreateEmployeeRequest): Promise<Employee> {
  return requestJson<Employee>('/api/tools/ems/employees', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateEmsEmployee(
  id: string,
  input: UpdateEmployeeRequest,
): Promise<Employee> {
  return requestJson<Employee>(`/api/tools/ems/employees/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function archiveEmsEmployee(id: string): Promise<Employee> {
  return requestJson<Employee>(
    `/api/tools/ems/employees/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
}

export function restoreEmsEmployee(id: string): Promise<Employee> {
  return requestJson<Employee>(
    `/api/tools/ems/employees/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  );
}

export function deleteEmsEmployee(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/ems/employees/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function bulkImportEmsEmployees(
  csv: string,
): Promise<BulkImportEmployeesResponse> {
  return requestJson<BulkImportEmployeesResponse>('/api/tools/ems/employees/bulk', {
    method: 'POST',
    body: JSON.stringify({ csv }),
  });
}

export function getEmsDepartments(): Promise<EmsDepartment[]> {
  return requestJson<EmsDepartment[]>('/api/tools/ems/departments');
}

export function createEmsDepartment(name: string): Promise<EmsDepartment> {
  return requestJson<EmsDepartment>('/api/tools/ems/departments', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function renameEmsDepartment(id: string, name: string): Promise<EmsDepartment> {
  return requestJson<EmsDepartment>(
    `/api/tools/ems/departments/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    },
  );
}

export function deleteEmsDepartment(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/ems/departments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function createEmsTeam(departmentId: string, name: string): Promise<EmsTeam> {
  return requestJson<EmsTeam>(
    `/api/tools/ems/departments/${encodeURIComponent(departmentId)}/teams`,
    {
      method: 'POST',
      body: JSON.stringify({ name }),
    },
  );
}

export function renameEmsTeam(id: string, name: string): Promise<EmsTeam> {
  return requestJson<EmsTeam>(`/api/tools/ems/teams/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export function deleteEmsTeam(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/ems/teams/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function getEmsNoteTypes(): Promise<EmsNoteType[]> {
  return requestJson<EmsNoteType[]>('/api/tools/ems/note-types');
}

export function createEmsNoteType(name: string): Promise<EmsNoteType> {
  return requestJson<EmsNoteType>('/api/tools/ems/note-types', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function renameEmsNoteType(id: string, name: string): Promise<EmsNoteType> {
  return requestJson<EmsNoteType>(
    `/api/tools/ems/note-types/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    },
  );
}

export function deleteEmsNoteType(id: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/ems/note-types/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getEmsEmployeeNotes(employeeId: string): Promise<EmsNote[]> {
  return requestJson<EmsNote[]>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/notes`,
  );
}

export function createEmsEmployeeNote(
  employeeId: string,
  input: CreateEmsNoteRequest,
): Promise<EmsNote> {
  return requestJson<EmsNote>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/notes`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateEmsNote(
  noteId: string,
  input: UpdateEmsNoteRequest,
): Promise<EmsNote> {
  return requestJson<EmsNote>(
    `/api/tools/ems/notes/${encodeURIComponent(noteId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteEmsNote(noteId: string): Promise<void> {
  return requestJson<void>(
    `/api/tools/ems/notes/${encodeURIComponent(noteId)}`,
    { method: 'DELETE' },
  );
}

export function retryEmsNote(noteId: string): Promise<EmsNote> {
  return requestJson<EmsNote>(
    `/api/tools/ems/notes/${encodeURIComponent(noteId)}/retry`,
    { method: 'POST' },
  );
}

export function searchEmsNotes(
  employeeId: string,
  input: SemanticSearchRequest,
): Promise<SemanticSearchResponse> {
  return requestJson<SemanticSearchResponse>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/notes/search`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function getEmsNotesForEmployees(
  employeeIds: readonly string[],
): Promise<EmsNote[]> {
  if (employeeIds.length === 0) {
    return Promise.resolve([]);
  }
  const query = encodeURIComponent(employeeIds.join(','));
  return requestJson<EmsNote[]>(`/api/tools/ems/notes?employeeIds=${query}`);
}

export async function exportEmsEmployeeNotes(
  employeeId: string,
  input: ExportEmsNotesRequest,
): Promise<{ blob: Blob; fileName: string }> {
  const response = await fetch(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/notes/export`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/zip',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  const fileName =
    match?.[1] ?? `employee-notes-${input.format}.zip`;
  const blob = await response.blob();
  return { blob, fileName };
}

export function emsNoteAttachmentUrl(noteId: string, attachmentId: string): string {
  return `/api/tools/ems/notes/${encodeURIComponent(noteId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function getAiSettings(): Promise<AiSettings> {
  return requestJson<AiSettings>('/api/ai/settings');
}

export function updateAiSettings(
  input: UpdateAiSettingsRequest,
): Promise<AiSettings> {
  return requestJson<AiSettings>('/api/ai/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function testAiSettings(
  input: TestAiSettingsRequest = {},
): Promise<TestAiSettingsResponse> {
  return requestJson<TestAiSettingsResponse>('/api/ai/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function reembedAllNotes(): Promise<ReembedAllResponse> {
  return requestJson<ReembedAllResponse>('/api/ai/reembed', {
    method: 'POST',
  });
}

export function getDeepSeekSettings(): Promise<DeepSeekSettings> {
  return requestJson<DeepSeekSettings>('/api/ai/deepseek/settings');
}

export function updateDeepSeekSettings(
  input: UpdateDeepSeekSettingsRequest,
): Promise<DeepSeekSettings> {
  return requestJson<DeepSeekSettings>('/api/ai/deepseek/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function testDeepSeekSettings(
  input: TestDeepSeekSettingsRequest = {},
): Promise<TestDeepSeekSettingsResponse> {
  return requestJson<TestDeepSeekSettingsResponse>('/api/ai/deepseek/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function retrieveAiModels(
  input: RetrieveAiModelsRequest,
): Promise<RetrieveAiModelsResponse> {
  return requestJson<RetrieveAiModelsResponse>('/api/ai/models', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getAiChatSettings(): Promise<AiChatSettings> {
  return requestJson<AiChatSettings>('/api/ai/chat/settings');
}

export function updateAiChatSettings(
  input: UpdateAiChatSettingsRequest,
): Promise<AiChatSettings> {
  return requestJson<AiChatSettings>('/api/ai/chat/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function testAiChatSettings(
  input: TestAiChatSettingsRequest = {},
): Promise<TestAiChatSettingsResponse> {
  return requestJson<TestAiChatSettingsResponse>('/api/ai/chat/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getAskThreads(
  employeeId: string,
): Promise<AskThreadSummary[]> {
  return requestJson<AskThreadSummary[]>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/ask/threads`,
  );
}

export function createAskThread(
  employeeId: string,
  title?: string,
): Promise<AskThread> {
  const payload: CreateAskThreadRequest =
    title !== undefined ? { title } : {};
  return requestJson<AskThread>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/ask/threads`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function getAskThread(
  employeeId: string,
  threadId: string,
): Promise<AskThread> {
  return requestJson<AskThread>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/ask/threads/${encodeURIComponent(threadId)}`,
  );
}

export function deleteAskThread(
  employeeId: string,
  threadId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/ask/threads/${encodeURIComponent(threadId)}`,
    { method: 'DELETE' },
  );
}

export async function streamAskMessage(
  employeeId: string,
  threadId: string,
  message: string,
  options: {
    signal?: AbortSignal;
    onEvent: (event: AskStreamEvent) => void;
  },
): Promise<void> {
  const response = await fetch(
    `/api/tools/ems/employees/${encodeURIComponent(employeeId)}/ask/threads/${encodeURIComponent(threadId)}/messages`,
    {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message }),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    let errorMessage = `Request failed: ${response.status} ${response.statusText}`;
    if (
      body &&
      typeof body === 'object' &&
      'message' in body &&
      typeof (body as { message?: unknown }).message === 'string'
    ) {
      errorMessage = (body as { message: string }).message;
    }
    throw new ApiError(response.status, errorMessage);
  }

  if (!response.body) {
    throw new ApiError(502, 'The Ask response stream was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    for (const rawLine of block.split('\n')) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) {
        continue;
      }
      const data = line.slice(5).trim();
      if (data.length === 0) {
        continue;
      }
      try {
        options.onEvent(JSON.parse(data) as AskStreamEvent);
      } catch {
        // Ignore malformed stream events.
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        processBlock(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim().length > 0) {
      processBlock(buffer);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation errors.
    }
  }
}

export function getProjects(): Promise<Project[]> {
  return requestJson<Project[]>('/api/tools/projects');
}

export function getProject(id: string): Promise<ProjectDetail> {
  return requestJson<ProjectDetail>(
    `/api/tools/projects/${encodeURIComponent(id)}`,
  );
}

export function createProject(input: CreateProjectRequest): Promise<Project> {
  return requestJson<Project>('/api/tools/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateProject(
  id: string,
  input: UpdateProjectRequest,
): Promise<Project> {
  return requestJson<Project>(`/api/tools/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function archiveProject(id: string): Promise<Project> {
  return requestJson<Project>(
    `/api/tools/projects/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
}

export function unarchiveProject(id: string): Promise<Project> {
  return requestJson<Project>(
    `/api/tools/projects/${encodeURIComponent(id)}/unarchive`,
    { method: 'POST' },
  );
}

export function deleteProject(id: string): Promise<void> {
  return requestJson<void>(`/api/tools/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function createProjectTask(
  projectId: string,
  input: CreateProjectTaskRequest,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/tasks`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateProjectTask(
  projectId: string,
  taskId: string,
  input: UpdateProjectTaskRequest,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteProjectTask(
  projectId: string,
  taskId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
  );
}

export function createProjectMilestone(
  projectId: string,
  input: CreateProjectMilestoneRequest,
): Promise<ProjectMilestone> {
  return requestJson<ProjectMilestone>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/milestones`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateProjectMilestone(
  projectId: string,
  milestoneId: string,
  input: UpdateProjectMilestoneRequest,
): Promise<ProjectMilestone> {
  return requestJson<ProjectMilestone>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteProjectMilestone(
  projectId: string,
  milestoneId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
    { method: 'DELETE' },
  );
}

export function createProjectNote(
  projectId: string,
  input: CreateProjectNoteRequest,
): Promise<ProjectNote> {
  return requestJson<ProjectNote>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/notes`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateProjectNote(
  projectId: string,
  noteId: string,
  input: UpdateProjectNoteRequest,
): Promise<ProjectNote> {
  return requestJson<ProjectNote>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/notes/${encodeURIComponent(noteId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteProjectNote(
  projectId: string,
  noteId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/notes/${encodeURIComponent(noteId)}`,
    { method: 'DELETE' },
  );
}

export function getProjectAskThreads(
  projectId: string,
): Promise<ProjectAskThreadSummary[]> {
  return requestJson<ProjectAskThreadSummary[]>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/ask/threads`,
  );
}

export function createProjectAskThread(
  projectId: string,
  title?: string,
): Promise<ProjectAskThread> {
  const payload: CreateProjectAskThreadRequest =
    title !== undefined ? { title } : {};
  return requestJson<ProjectAskThread>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/ask/threads`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function getProjectAskThread(
  projectId: string,
  threadId: string,
): Promise<ProjectAskThread> {
  return requestJson<ProjectAskThread>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/ask/threads/${encodeURIComponent(threadId)}`,
  );
}

export function deleteProjectAskThread(
  projectId: string,
  threadId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/ask/threads/${encodeURIComponent(threadId)}`,
    { method: 'DELETE' },
  );
}

export async function streamProjectAskMessage(
  projectId: string,
  threadId: string,
  message: string,
  options: {
    signal?: AbortSignal;
    onEvent: (event: ProjectAskStreamEvent) => void;
  },
): Promise<void> {
  const response = await fetch(
    `/api/tools/projects/${encodeURIComponent(projectId)}/ask/threads/${encodeURIComponent(threadId)}/messages`,
    {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message } satisfies ProjectAskMessageRequest),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    let errorMessage = `Request failed: ${response.status} ${response.statusText}`;
    if (
      body &&
      typeof body === 'object' &&
      'message' in body &&
      typeof (body as { message?: unknown }).message === 'string'
    ) {
      errorMessage = (body as { message: string }).message;
    }
    throw new ApiError(response.status, errorMessage);
  }

  if (!response.body) {
    throw new ApiError(502, 'The Ask response stream was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    for (const rawLine of block.split('\n')) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) {
        continue;
      }
      const data = line.slice(5).trim();
      if (data.length === 0) {
        continue;
      }
      try {
        options.onEvent(JSON.parse(data) as ProjectAskStreamEvent);
      } catch {
        // Ignore malformed stream events.
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        processBlock(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim().length > 0) {
      processBlock(buffer);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation errors.
    }
  }
}

export function addProjectTaskDependency(
  projectId: string,
  taskId: string,
  dependsOnTaskId: string,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/dependencies`,
    {
      method: 'POST',
      body: JSON.stringify({ dependsOnTaskId }),
    },
  );
}

export function deleteProjectTaskDependency(
  projectId: string,
  taskId: string,
  dependsOnTaskId: string,
): Promise<void> {
  return requestJson<void>(
    `/api/tools/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/dependencies/${encodeURIComponent(dependsOnTaskId)}`,
    { method: 'DELETE' },
  );
}

export function projectAttachmentUrl(
  projectId: string,
  attachmentId: string,
): string {
  return `/api/tools/projects/${encodeURIComponent(projectId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function projectTaskAttachmentUrl(
  projectId: string,
  taskId: string,
  attachmentId: string,
): string {
  return `/api/tools/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`;
}
