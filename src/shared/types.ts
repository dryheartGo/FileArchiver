// ==================== Task & Workflow Types ====================

export type TaskMode = "watch" | "schedule" | "once";
export type TaskStatus = "idle" | "running" | "paused" | "completed" | "error";
export type OverwriteMode = "overwrite" | "skip";
export type FilterOperator = "and" | "or";
export type FilterConditionType =
  | "name-contains"
  | "name-regex"
  | "ext"
  | "size-lt"
  | "size-gt"
  | "modified-before"
  | "modified-after";
export type StepType = "filter" | "move" | "extract" | "compress" | "delete";

export interface FilterCondition {
  id: string;
  type: FilterConditionType;
  value: string;
}

export interface FilterConfig {
  operator: FilterOperator;
  conditions: FilterCondition[];
}

export interface MoveConfig {
  destination: string;
  overwrite: OverwriteMode;
}

export interface ExtractConfig {
  mode: "current" | "separate";
  password?: string;
  overwrite: OverwriteMode;
  /** 解压成功后删除对应压缩包文件 */
  deleteSource?: boolean;
  /** 本任务全部步骤成功结束后，删除本步骤解压出的文件/文件夹（相对「解压完成后删压缩包」独立） */
  deleteOutputsOnTaskSuccess?: boolean;
}

export interface CompressConfig {
  mode: "single" | "separate";
  /** 单个压缩包主文件名；按父目录分包时若填写则各包均用此名（位于各自父目录下），留空则用父文件夹名 */
  outputName?: string;
  /**
   * 仅 `mode === "single"` 时有效：按每个文件/文件夹的**直接父目录**分组，
   * 在对应父目录内各生成一个压缩包；包名见 `outputName`，未填时为该父文件夹名。
   * 省略或为 `true` 时开启；仅显式 `false` 为关闭（默认开启）。
   */
  singleGroupByParentDir?: boolean;
  format: "zip" | "tar" | "7z";
  password?: string;
  level?: number;
  /** 压缩成功后删除参与压缩的源文件/文件夹 */
  deleteSource?: boolean;
  /** 本任务全部步骤成功结束后，删除本步骤生成的压缩包文件 */
  deleteOutputsOnTaskSuccess?: boolean;
}

export interface DeleteConfig {
  permanent: boolean;
}

export interface StepConfig {
  filter?: FilterConfig;
  move?: MoveConfig;
  extract?: ExtractConfig;
  compress?: CompressConfig;
  delete?: DeleteConfig;
}

export interface WorkflowStep {
  id: string;
  type: StepType;
  name: string;
  config: StepConfig;
}

export interface Task {
  id: string;
  name: string;
  watchFolder: string;
  mode: TaskMode;
  scheduleInterval?: number; // minutes for schedule mode
  steps: WorkflowStep[];
  status: TaskStatus;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  enabled: boolean;
}

// ==================== Execution Types ====================

export interface FileItem {
  path: string;
  name: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
}

/** 筛选验证（与任务运行时监听目录第一层扫描一致） */
export interface FilterPreviewResult {
  total: number;
  matched: FileItem[];
}

export interface ExecutionContext {
  taskId: string;
  runId: string;
  files: FileItem[];
  currentIndex: number;
}

export interface StepResult {
  success: boolean;
  files: FileItem[];
  message?: string;
  /** 解压/压缩步骤可选：任务整体成功后再删除这些磁盘路径 */
  deferredOutputPaths?: string[];
}

/** 筛选日志明细：完整输入列表 + 是否通过本步筛选（供界面高亮） */
export type LogFilterResultItem = Pick<
  FileItem,
  "path" | "name" | "isDirectory"
> & {
  matched: boolean;
};

/** 日志结构化明细（如筛选步骤），供界面展开查看 */
export type LogEntryDetail = {
  kind: "filter-result";
  items: LogFilterResultItem[];
};

export interface LogEntry {
  id: string;
  taskId: string;
  runId: string;
  stepId?: string;
  timestamp: number;
  level: "info" | "warn" | "error";
  message: string;
  detail?: LogEntryDetail;
}

export interface TaskRun {
  runId: string;
  taskId: string;
  startedAt: number;
  endedAt?: number;
  status: "running" | "completed" | "error" | "stopped";
  currentStepIndex: number;
  totalSteps: number;
  currentFiles: FileItem[];
  logs: LogEntry[];
}

/** 运行中进度（含用户停止后的瞬时状态，与 Task.status 语义不同） */
export type TaskProgressStatus = TaskStatus | "stopped";

export interface TaskProgress {
  taskId: string;
  runId?: string;
  status: TaskProgressStatus;
  currentStepIndex: number;
  totalSteps: number;
  currentFileCount: number;
  message?: string;
}

// ==================== IPC Channel Types ====================

export interface IpcChannels {
  // Task CRUD
  "task:create": (
    task: Omit<Task, "id" | "createdAt" | "status">,
  ) => Promise<Task>;
  "task:update": (task: Task) => Promise<Task>;
  "task:delete": (taskId: string) => Promise<void>;
  "task:list": () => Promise<Task[]>;
  "task:get": (taskId: string) => Promise<Task | null>;
  /** 基于已有任务复制为新任务（新 id、步骤与条件 id 均重建，默认禁用） */
  "task:duplicate": (taskId: string) => Promise<Task>;
  // Task control
  "task:run": (taskId: string) => Promise<void>;
  "task:stop": (taskId: string) => Promise<void>;
  "task:enable": (taskId: string, enabled: boolean) => Promise<void>;
  // Events
  "task:progress": (progress: TaskProgress) => void;
  "task:log": (log: LogEntry) => void;
  "task:completed": (data: {
    taskId: string;
    runId: string;
    success: boolean;
  }) => void;
  // Logs
  "log:list": (taskId: string, runId?: string) => Promise<LogEntry[]>;
  "log:clear": (taskId: string) => Promise<void>;
  // Settings
  "settings:get": () => Promise<AppSettings>;
  "settings:set": (settings: Partial<AppSettings>) => Promise<void>;
  // Dialog
  "dialog:selectFolder": () => Promise<string | null>;
  /** 扫描监听目录并按筛选配置预览结果（与运行时第一层扫描一致） */
  "filter:preview": (payload: {
    watchFolder: string;
    filter: FilterConfig;
  }) => Promise<FilterPreviewResult>;
}

export interface AppSettings {
  defaultOverwriteMode: OverwriteMode;
  maxLogEntries: number;
  theme: "dark" | "light";
}
