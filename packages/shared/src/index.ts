/**
 * Types shared between the Fastify server and the React web app.
 *
 * This package is intentionally type-only so both sides can import it with
 * `import type` and it never needs to be emitted or bundled at runtime.
 */

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface ToolSummary {
  id: string;
  name: string;
  description: string;
}

export interface VerifyCredentialsRequest {
  username: string;
  password: string;
}

export interface VerifyCredentialsResponse {
  ok: true;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ChangePasswordResponse {
  ok: true;
}

export interface AppSetting {
  id: string;
  enabled: boolean;
}

export interface AppSettingsResponse {
  apps: AppSetting[];
}

export interface UpdateAppSettingRequest {
  enabled: boolean;
}

export interface ReorderAppSettingsRequest {
  ids: string[];
}

export interface ShortcutBinding {
  primary: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

export interface ShortcutBindings {
  sidebar: ShortcutBinding;
  theme: ShortcutBinding;
  commandMenu: ShortcutBinding;
}

export interface ShortcutSettings extends ShortcutBindings {
  updatedAt: string | null;
}

export interface UpdateShortcutSettingsRequest extends ShortcutBindings {}

export interface WorldClock {
  id: string;
  label: string;
  timeZone: string;
}

export interface WorldClockInput {
  label: string;
  timeZone: string;
}

export interface WorldClockSettings {
  clocks: WorldClock[];
  updatedAt: string | null;
}

export interface UpdateWorldClockSettingsRequest {
  clocks: WorldClockInput[];
}

export interface LoginBackgroundSettings {
  custom: boolean;
  mimeType: string | null;
  size: number | null;
  updatedAt: string | null;
  url: string;
}

export interface UpdateLoginBackgroundRequest {
  dataBase64: string;
}

export interface VaultFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VaultTag {
  id: string;
  name: string;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface VaultFile {
  id: string;
  originalName: string;
  mimeType: string;
  extension: string;
  size: number;
  createdAt: string;
  lastModifiedAt: string;
  updatedAt: string;
  folderId: string | null;
  folderName: string | null;
  tags: string[];
  notes: string | null;
  favorite: boolean;
}

export interface CreateVaultFolderRequest {
  name: string;
  parentId?: string | null;
}

export interface UpdateVaultFolderRequest {
  name?: string;
  parentId?: string | null;
}

export interface UploadVaultFileRequest {
  name: string;
  mimeType?: string;
  lastModified: string;
  folderId?: string | null;
  tags?: string[];
  notes?: string | null;
  dataBase64: string;
}

export interface UpdateVaultFileRequest {
  name?: string;
  folderId?: string | null;
  tags?: string[];
  notes?: string | null;
  favorite?: boolean;
}

export interface RenameVaultTagRequest {
  name: string;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  pinned: boolean;
  webEnabled: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatAttachment {
  id: string;
  threadId: string;
  messageId: string | null;
  kind: 'vault' | 'upload' | 'note';
  vaultFileId: string | null;
  noteId: string | null;
  name: string;
  mimeType: string;
  size: number;
  extractStatus: 'pending' | 'extracted' | 'empty' | 'unsupported' | 'failed';
  extractError: string | null;
  createdAt: string;
}

export interface ChatSource {
  id: string;
  type: 'file' | 'web';
  title: string;
  url: string | null;
  subtitle: string | null;
}

export interface ChatToolCall {
  id: string;
  name: string;
  status: 'running' | 'complete' | 'error';
  input: string;
  output: string | null;
  error: string | null;
}

export interface ChatTraceStep {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'complete' | 'error';
  detail?: string | null;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  kind: 'message' | 'plan';
  content: string;
  reasoning: string | null;
  status: 'streaming' | 'complete' | 'error' | 'stopped';
  error: string | null;
  planStatus: 'pending' | 'approved' | null;
  trace: ChatTraceStep[];
  tools: ChatToolCall[];
  sources: ChatSource[];
  serverToolCalls?: unknown[];
  annotations?: unknown[];
  attachments: ChatAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatCheckpoint {
  id: string;
  threadId: string;
  messageId: string;
  label: string;
  createdAt: string;
}

export interface ChatThread extends ChatThreadSummary {
  messages: ChatMessage[];
  checkpoints: ChatCheckpoint[];
}

export interface CreateChatThreadRequest {
  title?: string;
  webEnabled?: boolean;
}

export interface UpdateChatThreadRequest {
  title?: string;
  pinned?: boolean;
  webEnabled?: boolean;
}

export interface ChatMessageRequest {
  content: string;
  attachmentIds?: string[];
  planMode?: boolean;
}

export interface ApproveChatPlanRequest {
  plan: string;
}

export interface EditChatMessageRequest {
  content: string;
  attachmentIds?: string[];
  planMode?: boolean;
}

export interface AddChatAttachmentRequest {
  kind: 'vault' | 'upload' | 'note';
  vaultFileId?: string;
  noteId?: string;
  name?: string;
  mimeType?: string;
  dataBase64?: string;
}

export interface CreateChatCheckpointRequest {
  label?: string;
}

export type ChatStreamEvent =
  | { type: 'thread'; thread: ChatThreadSummary }
  | { type: 'message'; message: ChatMessage }
  | { type: 'message-updated'; message: ChatMessage }
  | { type: 'delta'; messageId: string; delta: string }
  | { type: 'reasoning'; messageId: string; delta: string }
  | { type: 'trace'; messageId: string; trace: ChatTraceStep[] }
  | { type: 'tools'; messageId: string; tools: ChatToolCall[] }
  | { type: 'sources'; messageId: string; sources: ChatSource[] }
  | { type: 'checkpoints'; threadId: string; checkpoints: ChatCheckpoint[] }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; message: string; messageId?: string };

export type WebSearchProvider = 'tavily' | 'firecrawl';

export interface WebSearchSettings {
  provider: WebSearchProvider;
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  configured: boolean;
  updatedAt: string | null;
}

export interface UpdateWebSearchSettingsRequest {
  provider?: WebSearchProvider;
  baseUrl: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
}

export interface TestWebSearchSettingsRequest {
  provider?: WebSearchProvider;
  baseUrl?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
}

export interface TestWebSearchSettingsResponse {
  ok: true;
  provider: WebSearchProvider;
}

export interface BookmarkType {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkCategory {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export type BookmarkLoginType = 'ms_sso' | 'freeipa' | 'normal_login';

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  typeId: string;
  typeName: string;
  categoryId: string;
  categoryName: string;
  loginType: BookmarkLoginType;
  tags: string[];
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBookmarkRequest {
  title: string;
  url: string;
  typeId: string;
  categoryId: string;
  loginType?: BookmarkLoginType;
  tags?: string[];
  favorite?: boolean;
}

export interface UpdateBookmarkRequest {
  title?: string;
  url?: string;
  typeId?: string;
  categoryId?: string;
  loginType?: BookmarkLoginType;
  tags?: string[];
  favorite?: boolean;
}

export interface CreateBookmarkTypeRequest {
  name: string;
}

export interface CreateBookmarkCategoryRequest {
  name: string;
}

export interface BulkImportEmployeeError {
  row: number;
  message: string;
}

export interface ApiErrorResponse {
  error: string;
  message: string;
  errors?: BulkImportEmployeeError[];
}

export type TodoPriority = 'high' | 'medium' | 'low';
export type TodoStatus = 'active' | 'done';
export type TodoProgress = 'open' | 'in_progress' | 'pending' | 'on_hold';

export interface TodoAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface NewTodoAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface Todo {
  id: string;
  title: string;
  notes: string | null;
  todoDate: string | null;
  dueDate: string | null;
  priority: TodoPriority;
  status: TodoStatus;
  progress: TodoProgress;
  tags: string[];
  attachments: TodoAttachment[];
  position: number;
  emsNoteId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface CreateTodoRequest {
  title: string;
  notes?: string | null;
  todoDate?: string | null;
  dueDate?: string | null;
  priority?: TodoPriority;
  progress?: TodoProgress;
  tags?: string[];
  attachments?: NewTodoAttachment[];
  emsNoteId?: string | null;
}

export interface UpdateTodoRequest {
  title?: string;
  notes?: string | null;
  todoDate?: string | null;
  dueDate?: string | null;
  priority?: TodoPriority;
  status?: TodoStatus;
  progress?: TodoProgress;
  tags?: string[];
  attachments?: NewTodoAttachment[];
  removeAttachmentIds?: string[];
}

export interface ReorderTodosRequest {
  ids: string[];
}

export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNoteRequest {
  title?: string;
  content?: string;
  tags?: string[];
  pinned?: boolean;
}

export interface UpdateNoteRequest {
  title?: string;
  content?: string;
  tags?: string[];
  pinned?: boolean;
}

export type NoteExportFormat = 'md' | 'docx' | 'pdf';

export interface ExportNoteRequest {
  format: NoteExportFormat;
}

export type EmployeeStatus = 'hired' | 'probation' | 'pip' | 'terminated';

export interface EmsTeam {
  id: string;
  departmentId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmsDepartment {
  id: string;
  name: string;
  teams: EmsTeam[];
  createdAt: string;
  updatedAt: string;
}

export interface Employee {
  id: string;
  fullLegalName: string;
  alsoKnownAs: string | null;
  employeeId: string;
  email: string;
  departmentId: string;
  departmentName: string;
  teamId: string | null;
  teamName: string | null;
  birthDate: string | null;
  dateJoined: string;
  status: EmployeeStatus;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEmployeeRequest {
  fullLegalName: string;
  alsoKnownAs?: string | null;
  employeeId: string;
  email: string;
  departmentId: string;
  teamId?: string | null;
  birthDate?: string | null;
  dateJoined: string;
  status?: EmployeeStatus;
}

export interface UpdateEmployeeRequest {
  fullLegalName?: string;
  alsoKnownAs?: string | null;
  employeeId?: string;
  email?: string;
  departmentId?: string;
  teamId?: string | null;
  birthDate?: string | null;
  dateJoined?: string;
  status?: EmployeeStatus;
}

export interface BulkImportEmployeesRequest {
  csv: string;
}

export interface BulkImportEmployeesResponse {
  imported: number;
}

export type EmsNoteSentiment = 'positive' | 'neutral' | 'negative';
export type EmsNoteStatus = 'backlog' | 'ongoing' | 'pending' | 'completed';
export type EmsEmbeddingStatus = 'pending' | 'embedded' | 'failed';
export type EmsAttachmentExtractStatus =
  | 'pending'
  | 'extracted'
  | 'empty'
  | 'unsupported'
  | 'failed';
export type EmsAttachmentEmbeddingStatus =
  | 'pending'
  | 'embedded'
  | 'failed'
  | 'skipped';

export interface EmsNoteType {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmsNoteAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  extractStatus: EmsAttachmentExtractStatus;
  extractError: string | null;
  embeddingStatus: EmsAttachmentEmbeddingStatus;
  embeddingError: string | null;
  createdAt: string;
}

export interface NewEmsNoteAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface EmsNote {
  id: string;
  employeeId: string;
  noteTypeId: string;
  noteTypeName: string;
  noteDate: string;
  title: string | null;
  body: string;
  sentiment: EmsNoteSentiment;
  status: EmsNoteStatus;
  embeddingStatus: EmsEmbeddingStatus;
  embeddingError: string | null;
  embeddingModel: string | null;
  embeddedAt: string | null;
  needsReembed: boolean;
  attachments: EmsNoteAttachment[];
  createdAt: string;
  updatedAt: string;
}

export type EmsNoteExportFormat = NoteExportFormat;

export interface ExportEmsNotesRequest {
  format: EmsNoteExportFormat;
  noteIds: string[];
}

export interface CreateEmsNoteRequest {
  noteTypeId: string;
  noteDate: string;
  title?: string | null;
  body: string;
  sentiment: EmsNoteSentiment;
  status?: EmsNoteStatus;
  attachments?: NewEmsNoteAttachment[];
}

export interface UpdateEmsNoteRequest {
  noteTypeId?: string;
  noteDate?: string;
  title?: string | null;
  body?: string;
  sentiment?: EmsNoteSentiment;
  status?: EmsNoteStatus;
  attachments?: NewEmsNoteAttachment[];
  removeAttachmentIds?: string[];
}

export interface SemanticSearchRequest {
  query: string;
  noteTypeId?: string | null;
  sentiment?: EmsNoteSentiment | null;
  status?: EmsNoteStatus | null;
  hasAttachments?: boolean | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface SemanticSearchResult {
  noteId: string;
  score: number;
}

export interface SemanticSearchResponse {
  query: string;
  results: SemanticSearchResult[];
}

export interface AiSettings {
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  embeddingModel: string;
  aiModel: string;
  configured: boolean;
  updatedAt: string | null;
}

export interface UpdateAiSettingsRequest {
  baseUrl: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  embeddingModel: string;
  aiModel?: string;
}

export interface TestAiSettingsRequest {
  baseUrl?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  embeddingModel?: string;
}

export interface TestAiSettingsResponse {
  ok: true;
  dimensions: number;
}

export interface ReembedAllResponse {
  queued: number;
  queuedProjects: number;
}

export interface DeepSeekSettings {
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  model: string;
  configured: boolean;
  updatedAt: string | null;
}

export interface UpdateDeepSeekSettingsRequest {
  baseUrl: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  model: string;
}

export interface TestDeepSeekSettingsRequest {
  baseUrl?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  model?: string;
}

export interface TestDeepSeekSettingsResponse {
  ok: true;
  model: string;
}

export type AiModelScope = 'embeddings' | 'deepseek' | 'chat';

export interface RetrieveAiModelsRequest {
  scope: AiModelScope;
  baseUrl: string;
  apiKey?: string | null;
  useSavedApiKey?: boolean;
}

export interface RetrieveAiModelsResponse {
  models: string[];
}

export interface RestoreBackupResponse {
  ok: true;
  safetyBackup: string;
  restoredAt: string;
}

export type UpdateInstallPhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'installing_dependencies'
  | 'backing_up'
  | 'activating'
  | 'restarting'
  | 'error';

export interface UpdateReleaseInfo {
  version: string;
  tag: string;
  name: string;
  notes: string;
  htmlUrl: string;
  publishedAt: string | null;
  assetName: string | null;
  assetSize: number | null;
}

export interface UpdateCheckResponse {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  release: UpdateReleaseInfo | null;
  checkedAt: string;
  cached: boolean;
}

export interface UpdateInstallRequest {
  version: string;
}

export interface UpdateInstallStartResponse {
  started: true;
  version: string;
}

export interface UpdateStatusResponse {
  phase: UpdateInstallPhase;
  version: string | null;
  message: string;
  error: string | null;
  backupFile: string | null;
  updatedAt: string | null;
}

export type AiChatProvider = 'deepseek' | 'openai_compatible';

export interface AiChatSettings {
  provider: AiChatProvider;
  deepseekConfigured: boolean;
  openaiCompatible: {
    baseUrl: string;
    apiKeyConfigured: boolean;
    apiKeyMasked: string | null;
    chatModel: string;
    configured: boolean;
  };
  updatedAt: string | null;
}

export interface UpdateAiChatSettingsRequest {
  provider: AiChatProvider;
  /** Legacy fallback fields kept for older clients; the UI now uses the OpenRouter card. */
  openaiBaseUrl?: string;
  openaiApiKey?: string | null;
  clearOpenaiApiKey?: boolean;
  openaiChatModel?: string;
}

export interface TestAiChatSettingsRequest {
  provider?: AiChatProvider;
  openaiBaseUrl?: string;
  openaiApiKey?: string | null;
  clearOpenaiApiKey?: boolean;
  openaiChatModel?: string;
}

export interface TestAiChatSettingsResponse {
  ok: true;
  provider: AiChatProvider;
  model: string;
}

export interface AskSource {
  noteId: string;
  title: string;
  noteDate: string;
  noteTypeName: string;
}

export type AskStepStatus = 'running' | 'done' | 'error';

export interface AskStep {
  key: string;
  label: string;
  status: AskStepStatus;
  detail?: string;
}

export interface AskMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  steps: AskStep[];
  sources: AskSource[];
  suggestions: string[];
  provider: string | null;
  model: string | null;
  createdAt: string;
}

export interface AskThreadSummary {
  id: string;
  employeeId: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AskThread extends AskThreadSummary {
  messages: AskMessage[];
}

export interface CreateAskThreadRequest {
  title?: string;
}

export interface AskMessageRequest {
  message: string;
}

export type AskStreamEvent =
  | { type: 'steps'; steps: AskStep[] }
  | { type: 'sources'; sources: AskSource[] }
  | { type: 'delta'; delta: string }
  | { type: 'suggestions'; suggestions: string[] }
  | { type: 'done'; message: AskMessage }
  | { type: 'error'; message: string };

export type ProjectAskSourceKind =
  | 'project'
  | 'task'
  | 'milestone'
  | 'note'
  | 'attachment';

export interface ProjectAskSource {
  id: string;
  kind: ProjectAskSourceKind;
  title: string;
  subtitle: string;
}

export interface ProjectAskMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  steps: AskStep[];
  sources: ProjectAskSource[];
  suggestions: string[];
  provider: string | null;
  model: string | null;
  createdAt: string;
}

export interface ProjectAskThreadSummary {
  id: string;
  projectId: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectAskThread extends ProjectAskThreadSummary {
  messages: ProjectAskMessage[];
}

export interface CreateProjectAskThreadRequest {
  title?: string;
}

export interface ProjectAskMessageRequest {
  message: string;
}

export type ProjectAskStreamEvent =
  | { type: 'steps'; steps: AskStep[] }
  | { type: 'sources'; sources: ProjectAskSource[] }
  | { type: 'delta'; delta: string }
  | { type: 'suggestions'; suggestions: string[] }
  | { type: 'done'; message: ProjectAskMessage }
  | { type: 'error'; message: string };

export type ProjectStatus = 'initiate' | 'in_progress' | 'on_hold' | 'completed';

export type ProjectTaskStatus =
  | 'open'
  | 'ongoing'
  | 'on_hold'
  | 'pending'
  | 'completed';

export interface ProjectAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface NewProjectAttachment {
  name: string;
  mimeType?: string;
  dataBase64: string;
}

export interface Project {
  id: string;
  title: string;
  description: string | null;
  objectives: string | null;
  startDate: string;
  dueDate: string;
  status: ProjectStatus;
  archived: boolean;
  archivedAt: string | null;
  progress: number;
  taskCount: number;
  stakeholders: string[];
  attachments: ProjectAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  category: string | null;
  status: ProjectTaskStatus;
  startDate: string;
  dueDate: string;
  notes: string | null;
  progress: number;
  isMilestone: boolean;
  dependsOnIds: string[];
  attachments: ProjectAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMilestone {
  id: string;
  projectId: string;
  title: string;
  date: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectNote {
  id: string;
  projectId: string;
  date: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends Project {
  tasks: ProjectTask[];
  milestones: ProjectMilestone[];
  notes: ProjectNote[];
}

export interface CreateProjectRequest {
  title: string;
  description?: string | null;
  objectives?: string | null;
  startDate: string;
  dueDate: string;
  onHold?: boolean;
  stakeholders?: string[];
  attachments?: NewProjectAttachment[];
}

export interface UpdateProjectRequest {
  title?: string;
  description?: string | null;
  objectives?: string | null;
  startDate?: string;
  dueDate?: string;
  onHold?: boolean;
  stakeholders?: string[];
  attachments?: NewProjectAttachment[];
  removeAttachmentIds?: string[];
}

export interface CreateProjectTaskRequest {
  title: string;
  category?: string | null;
  status?: ProjectTaskStatus;
  startDate: string;
  dueDate: string;
  notes?: string | null;
  progress: number;
  isMilestone?: boolean;
  dependsOnIds?: string[];
  attachments?: NewProjectAttachment[];
}

export interface UpdateProjectTaskRequest {
  title?: string;
  category?: string | null;
  status?: ProjectTaskStatus;
  startDate?: string;
  dueDate?: string;
  notes?: string | null;
  progress?: number;
  isMilestone?: boolean;
  dependsOnIds?: string[];
  attachments?: NewProjectAttachment[];
  removeAttachmentIds?: string[];
}

export interface CreateProjectMilestoneRequest {
  title: string;
  date: string;
}

export interface UpdateProjectMilestoneRequest {
  title?: string;
  date?: string;
}

export interface CreateProjectDependencyRequest {
  dependsOnTaskId: string;
}

export interface CreateProjectNoteRequest {
  date: string;
  text: string;
}

export interface UpdateProjectNoteRequest {
  text?: string;
}
