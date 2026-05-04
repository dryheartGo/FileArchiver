import { useState } from "react";
import {
  Task,
  WorkflowStep,
  StepType,
  FilterCondition,
  FilterConfig,
  FilterOperator,
  OverwriteMode,
  StepConfig,
  FileItem,
} from "../../../shared/types";
import { taskUsesAutoSchedule } from "../taskSchedule";

interface Props {
  store: {
    createTask: (
      task: Omit<Task, "id" | "createdAt" | "status">,
    ) => Promise<Task>;
    updateTask: (task: Task) => Promise<Task>;
    selectFolder: () => Promise<string | null>;
    selectedTaskId: string | null;
    tasks: Task[];
    setSelectedTaskId: (id: string | null) => void;
  };
  editTask?: Task | null;
  onSaved?: () => void;
  onCancel?: () => void;
}

const STEP_TYPE_LABELS: Record<StepType, string> = {
  filter: "筛选",
  move: "移动",
  extract: "解压",
  compress: "压缩",
  delete: "删除",
};

function createEmptyStep(type: StepType, index: number): WorkflowStep {
  const id = `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const configs: Record<StepType, StepConfig> = {
    filter: { filter: { operator: "and", conditions: [] } },
    move: { move: { destination: "", overwrite: "skip" } },
    extract: { extract: { mode: "current", overwrite: "skip" } },
    compress: {
      compress: {
        mode: "single",
        format: "zip",
        singleGroupByParentDir: true,
      },
    },
    delete: { delete: { permanent: true } },
  };
  return {
    id,
    type,
    name: `${STEP_TYPE_LABELS[type]} ${index + 1}`,
    config: configs[type],
  };
}

function createEmptyCondition(): FilterCondition {
  return {
    id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "name-contains",
    value: "",
  };
}

export default function TaskEditor({
  store,
  editTask,
  onSaved,
  onCancel,
}: Props): JSX.Element {
  const taskToEdit =
    editTask || store.tasks.find((t) => t.id === store.selectedTaskId);
  const isEditing = !!taskToEdit;

  const [name, setName] = useState(taskToEdit?.name || "");
  const [watchFolder, setWatchFolder] = useState(taskToEdit?.watchFolder || "");
  const [mode, setMode] = useState<Task["mode"]>(taskToEdit?.mode || "once");
  const [scheduleInterval, setScheduleInterval] = useState(
    taskToEdit?.scheduleInterval || 60,
  );
  const [steps, setSteps] = useState<WorkflowStep[]>(taskToEdit?.steps || []);
  const [enabled, setEnabled] = useState(taskToEdit?.enabled ?? true);
  const [filterPreview, setFilterPreview] = useState<{
    open: boolean;
    loading: boolean;
    total: number;
    matched: FileItem[];
    error: string | null;
  }>({
    open: false,
    loading: false,
    total: 0,
    matched: [],
    error: null,
  });

  const runFilterPreview = async (
    filterConfig: FilterConfig,
  ): Promise<void> => {
    if (!watchFolder.trim()) {
      setFilterPreview({
        open: true,
        loading: false,
        total: 0,
        matched: [],
        error: "请先选择监听文件夹",
      });
      return;
    }
    setFilterPreview({
      open: true,
      loading: true,
      total: 0,
      matched: [],
      error: null,
    });
    try {
      const res = await window.electronAPI.filter.preview({
        watchFolder: watchFolder.trim(),
        filter: filterConfig,
      });
      setFilterPreview({
        open: true,
        loading: false,
        total: res.total,
        matched: res.matched,
        error: null,
      });
    } catch (e) {
      setFilterPreview({
        open: true,
        loading: false,
        total: 0,
        matched: [],
        error: (e as Error).message,
      });
    }
  };

  const handleBrowse = async (): Promise<void> => {
    const folder = await store.selectFolder();
    if (folder) setWatchFolder(folder);
  };

  const addStep = (type: StepType): void => {
    setSteps((prev) => [...prev, createEmptyStep(type, prev.length)]);
  };

  const removeStep = (index: number): void => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  };

  const moveStep = (index: number, direction: -1 | 1): void => {
    setSteps((prev) => {
      const next = [...prev];
      const newIndex = index + direction;
      if (newIndex < 0 || newIndex >= next.length) return prev;
      const temp = next[index];
      next[index] = next[newIndex];
      next[newIndex] = temp;
      return next;
    });
  };

  const updateStep = (
    index: number,
    updater: (step: WorkflowStep) => WorkflowStep,
  ): void => {
    setSteps((prev) => prev.map((s, i) => (i === index ? updater(s) : s)));
  };

  const handleSave = async (): Promise<void> => {
    const taskData: Omit<Task, "id" | "createdAt" | "status"> = {
      name: name || "未命名任务",
      watchFolder,
      mode,
      scheduleInterval: mode === "schedule" ? scheduleInterval : undefined,
      steps,
      enabled: taskUsesAutoSchedule({ mode }) ? enabled : true,
    };

    if (isEditing && taskToEdit) {
      await store.updateTask({ ...taskToEdit, ...taskData });
      onSaved?.();
    } else {
      const t = await store.createTask(taskData);
      store.setSelectedTaskId(t.id);
    }
  };

  const handleCancel = (): void => {
    if (isEditing && taskToEdit) {
      store.setSelectedTaskId(taskToEdit.id);
      onCancel?.();
    } else {
      const fallbackTask = store.tasks[0];
      if (fallbackTask) {
        store.setSelectedTaskId(fallbackTask.id);
      } else {
        setName("");
        setWatchFolder("");
        setMode("once");
        setScheduleInterval(60);
        setSteps([]);
        setEnabled(true);
      }
    }
  };

  return (
    <div className="task-editor">
      <div className="editor-header">
        <div className="editor-header-main">
          <h2>{isEditing ? "编辑任务" : "新建任务"}</h2>
          <p>
            {isEditing ? "修改您的工作流配置" : "创建一个新的文件处理工作流"}
          </p>
        </div>
        <div className="editor-header-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={handleCancel}
          >
            取消
          </button>
          <button type="button" className="btn-primary" onClick={handleSave}>
            {isEditing ? "保存修改" : "创建任务"}
          </button>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-title">基本信息</div>
        <div className="form-row">
          <div className="form-group">
            <label>任务名称</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="我的工作流"
            />
          </div>
          <div className="form-group">
            <label>执行模式</label>
            <select
              value={mode}
              onChange={(e) => {
                const m = e.target.value as Task["mode"];
                setMode(m);
                if (m === "once") setEnabled(true);
              }}
            >
              <option value="once">单次执行（手动）</option>
              <option value="watch">实时监控文件夹</option>
              <option value="schedule">定时执行</option>
            </select>
          </div>
        </div>
        {mode === "schedule" && (
          <div className="form-row">
            <div className="form-group">
              <label>间隔时间（分钟）</label>
              <input
                type="number"
                min={1}
                value={scheduleInterval}
                onChange={(e) =>
                  setScheduleInterval(parseInt(e.target.value, 10) || 1)
                }
              />
            </div>
          </div>
        )}
        <div className="form-row">
          <div className="form-group">
            <label>监听文件夹</label>
            <div className="folder-select-row">
              <input value={watchFolder} readOnly placeholder="选择文件夹..." />
              <button className="btn-browse" onClick={handleBrowse}>
                浏览
              </button>
            </div>
          </div>
        </div>
        {taskUsesAutoSchedule({ mode }) && (
          <div className="form-row">
            <div
              className="form-group"
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <input
                type="checkbox"
                id="enabled"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                style={{ width: "auto" }}
              />
              <label htmlFor="enabled" style={{ margin: 0 }}>
                保存后开启自动调度（监听文件夹 / 定时）
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="form-section">
        <div className="form-section-title">工作流步骤</div>
        <div className="steps-container">
          {steps.map((step, index) => (
            <StepConfigCard
              key={step.id}
              step={step}
              index={index}
              totalSteps={steps.length}
              onUpdate={(updater) => updateStep(index, updater)}
              onRemove={() => removeStep(index)}
              onMove={(dir) => moveStep(index, dir)}
              onFilterPreview={
                index === 0 && step.type === "filter"
                  ? runFilterPreview
                  : undefined
              }
            />
          ))}
          <div
            className="step-add-menu"
            style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
          >
            {(
              ["filter", "move", "extract", "compress", "delete"] as StepType[]
            ).map((type) => (
              <button
                key={type}
                className="btn-add-step"
                style={{ width: "auto" }}
                onClick={() => addStep(type)}
              >
                + {STEP_TYPE_LABELS[type]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="form-actions">
        <button className="btn-secondary" onClick={handleCancel}>
          取消
        </button>
        <button className="btn-primary" onClick={handleSave}>
          {isEditing ? "保存修改" : "创建任务"}
        </button>
      </div>

      {filterPreview.open && (
        <FilterPreviewModal
          loading={filterPreview.loading}
          total={filterPreview.total}
          matched={filterPreview.matched}
          error={filterPreview.error}
          onClose={() =>
            setFilterPreview((s) => ({
              ...s,
              open: false,
              error: null,
            }))
          }
        />
      )}
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function FilterPreviewModal({
  loading,
  total,
  matched,
  error,
  onClose,
}: {
  loading: boolean;
  total: number;
  matched: FileItem[];
  error: string | null;
  onClose: () => void;
}): JSX.Element {
  return (
    <div
      className="filter-preview-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="filter-preview-modal"
        role="dialog"
        aria-labelledby="filter-preview-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="filter-preview-modal-header">
          <h3 id="filter-preview-title">筛选验证</h3>
          <button
            type="button"
            className="btn-icon filter-preview-close"
            onClick={onClose}
            aria-label="关闭"
          >
            ×
          </button>
        </div>
        <div className="filter-preview-modal-body">
          {loading && (
            <p className="filter-preview-status">正在扫描监听目录…</p>
          )}
          {!loading && error && <p className="filter-preview-error">{error}</p>}
          {!loading && !error && (
            <>
              <p className="filter-preview-summary">
                监听目录第一层共 <strong>{total}</strong> 项，命中{" "}
                <strong>{matched.length}</strong> 项
              </p>
              <div className="filter-preview-list-wrap">
                {matched.length === 0 ? (
                  <p className="filter-preview-empty">无匹配项</p>
                ) : (
                  <ul className="filter-preview-list">
                    {matched.map((f) => (
                      <li key={f.path} className="filter-preview-item">
                        <span className="filter-preview-item-icon">
                          {f.isDirectory ? "📁" : "📄"}
                        </span>
                        <span className="filter-preview-item-main">
                          <span className="filter-preview-item-name">
                            {f.name}
                          </span>
                          <span className="filter-preview-item-path">
                            {f.path}
                          </span>
                        </span>
                        <span className="filter-preview-item-meta">
                          {!f.isDirectory && formatBytes(f.size)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
        <div className="filter-preview-modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

function StepConfigCard({
  step,
  index,
  totalSteps,
  onUpdate,
  onRemove,
  onMove,
  onFilterPreview,
}: {
  step: WorkflowStep;
  index: number;
  totalSteps: number;
  onUpdate: (updater: (step: WorkflowStep) => WorkflowStep) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onFilterPreview?: (config: FilterConfig) => Promise<void>;
}): JSX.Element {
  return (
    <div className="step-card animate-slide-in">
      <div className="step-card-header">
        <span className="step-number">{index + 1}</span>
        <span className="step-type-badge">{STEP_TYPE_LABELS[step.type]}</span>
        <div className="step-name-field">
          <label className="step-name-label" htmlFor={`step-name-${step.id}`}>
            名称
          </label>
          <input
            id={`step-name-${step.id}`}
            className="step-name-input"
            value={step.name}
            onChange={(e) => onUpdate((s) => ({ ...s, name: e.target.value }))}
            placeholder="步骤显示名称"
            autoComplete="off"
            spellCheck={false}
            aria-label="步骤名称"
          />
        </div>
        <div className="step-actions">
          <button
            className="btn-icon"
            onClick={() => onMove(-1)}
            disabled={index === 0}
          >
            ↑
          </button>
          <button
            className="btn-icon"
            onClick={() => onMove(1)}
            disabled={index === totalSteps - 1}
          >
            ↓
          </button>
          <button
            className="btn-icon"
            onClick={onRemove}
            style={{ color: "var(--error)" }}
          >
            ×
          </button>
        </div>
      </div>
      <div className="step-card-body">
        {step.type === "filter" && (
          <FilterConfigPanel
            config={step.config.filter!}
            onChange={(config) =>
              onUpdate((s) => ({
                ...s,
                config: { ...s.config, filter: config },
              }))
            }
            onValidate={
              onFilterPreview ? (cfg) => void onFilterPreview(cfg) : undefined
            }
          />
        )}
        {step.type === "move" && (
          <MoveConfigPanel
            config={step.config.move!}
            onChange={(config) =>
              onUpdate((s) => ({ ...s, config: { ...s.config, move: config } }))
            }
          />
        )}
        {step.type === "extract" && (
          <ExtractConfigPanel
            config={step.config.extract!}
            onChange={(config) =>
              onUpdate((s) => ({
                ...s,
                config: { ...s.config, extract: config },
              }))
            }
          />
        )}
        {step.type === "compress" && (
          <CompressConfigPanel
            config={step.config.compress!}
            onChange={(config) =>
              onUpdate((s) => ({
                ...s,
                config: { ...s.config, compress: config },
              }))
            }
          />
        )}
        {step.type === "delete" && (
          <DeleteConfigPanel
            config={step.config.delete!}
            onChange={(config) =>
              onUpdate((s) => ({
                ...s,
                config: { ...s.config, delete: config },
              }))
            }
          />
        )}
      </div>
    </div>
  );
}

function FilterConfigPanel({
  config,
  onChange,
  onValidate,
}: {
  config: { operator: FilterOperator; conditions: FilterCondition[] };
  onChange: (config: {
    operator: FilterOperator;
    conditions: FilterCondition[];
  }) => void;
  onValidate?: (config: FilterConfig) => void | Promise<void>;
}): JSX.Element {
  const addCondition = (): void => {
    onChange({
      ...config,
      conditions: [...config.conditions, createEmptyCondition()],
    });
  };

  const removeCondition = (idx: number): void => {
    onChange({
      ...config,
      conditions: config.conditions.filter((_, i) => i !== idx),
    });
  };

  const updateCondition = (
    idx: number,
    updater: (c: FilterCondition) => FilterCondition,
  ): void => {
    onChange({
      ...config,
      conditions: config.conditions.map((c, i) => (i === idx ? updater(c) : c)),
    });
  };

  return (
    <div>
      <div className="filter-operator-toolbar">
        <div className="operator-selector">
          <button
            className={`btn-operator ${config.operator === "and" ? "active" : ""}`}
            onClick={() => onChange({ ...config, operator: "and" })}
          >
            且
          </button>
          <button
            className={`btn-operator ${config.operator === "or" ? "active" : ""}`}
            onClick={() => onChange({ ...config, operator: "or" })}
          >
            或
          </button>
        </div>
        {onValidate && (
          <button
            type="button"
            className="btn-secondary btn-filter-validate"
            title="扫描监听目录第一层并预览筛选结果"
            onClick={() => void onValidate(config)}
          >
            验证
          </button>
        )}
      </div>
      <div className="conditions-list">
        {config.conditions.map((cond, idx) => (
          <div key={cond.id} className="condition-row">
            <select
              value={cond.type}
              onChange={(e) =>
                updateCondition(idx, (c) => ({
                  ...c,
                  type: e.target.value as FilterCondition["type"],
                }))
              }
            >
              <option value="name-contains">文件名包含</option>
              <option value="name-regex">文件名正则</option>
              <option value="ext">扩展名</option>
              <option value="size-lt">大小小于</option>
              <option value="size-gt">大小大于</option>
              <option value="modified-before">修改时间早于</option>
              <option value="modified-after">修改时间晚于</option>
            </select>
            <input
              value={cond.value}
              onChange={(e) =>
                updateCondition(idx, (c) => ({ ...c, value: e.target.value }))
              }
              placeholder="请输入值..."
            />
            <button
              className="btn-icon"
              onClick={() => removeCondition(idx)}
              style={{ color: "var(--error)" }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button
        className="btn-add-step"
        style={{ marginTop: 8 }}
        onClick={addCondition}
      >
        + 添加条件
      </button>
    </div>
  );
}

function MoveConfigPanel({
  config,
  onChange,
}: {
  config: { destination: string; overwrite: OverwriteMode };
  onChange: (config: { destination: string; overwrite: OverwriteMode }) => void;
}): JSX.Element {
  return (
    <div className="form-row">
      <div className="form-group">
        <label>目标文件夹</label>
        <input
          value={config.destination}
          onChange={(e) => onChange({ ...config, destination: e.target.value })}
          placeholder="请输入目标目录路径"
        />
      </div>
      <div className="form-group">
        <label>冲突处理</label>
        <select
          value={config.overwrite}
          onChange={(e) =>
            onChange({ ...config, overwrite: e.target.value as OverwriteMode })
          }
        >
          <option value="skip">跳过</option>
          <option value="overwrite">覆盖</option>
        </select>
      </div>
    </div>
  );
}

function ExtractConfigPanel({
  config,
  onChange,
}: {
  config: {
    mode: "current" | "separate";
    password?: string;
    overwrite: OverwriteMode;
    deleteSource?: boolean;
    deleteOutputsOnTaskSuccess?: boolean;
  };
  onChange: (config: {
    mode: "current" | "separate";
    password?: string;
    overwrite: OverwriteMode;
    deleteSource?: boolean;
    deleteOutputsOnTaskSuccess?: boolean;
  }) => void;
}): JSX.Element {
  return (
    <div>
      <div className="form-row">
        <div className="form-group">
          <label>解压位置</label>
          <select
            value={config.mode}
            onChange={(e) =>
              onChange({
                ...config,
                mode: e.target.value as "current" | "separate",
              })
            }
          >
            <option value="current">当前目录</option>
            <option value="separate">按文件创建独立目录</option>
          </select>
        </div>
        <div className="form-group">
          <label>解压密码（可选）</label>
          <input
            type="password"
            value={config.password || ""}
            onChange={(e) => onChange({ ...config, password: e.target.value })}
            placeholder="无密码可留空"
          />
        </div>
        <div className="form-group">
          <label>冲突处理</label>
          <select
            value={config.overwrite}
            onChange={(e) =>
              onChange({
                ...config,
                overwrite: e.target.value as OverwriteMode,
              })
            }
          >
            <option value="skip">跳过</option>
            <option value="overwrite">覆盖</option>
          </select>
        </div>
      </div>
      <div className="step-delete-options">
        <label>
          <input
            type="checkbox"
            checked={config.deleteSource ?? false}
            onChange={(e) =>
              onChange({ ...config, deleteSource: e.target.checked })
            }
          />
          <span>解压后删包</span>
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.deleteOutputsOnTaskSuccess ?? false}
            onChange={(e) =>
              onChange({
                ...config,
                deleteOutputsOnTaskSuccess: e.target.checked,
              })
            }
          />
          <span>任务成功删产出</span>
        </label>
      </div>
    </div>
  );
}

function CompressConfigPanel({
  config,
  onChange,
}: {
  config: {
    mode: "single" | "separate";
    outputName?: string;
    singleGroupByParentDir?: boolean;
    format: "zip" | "tar" | "7z";
    password?: string;
    deleteSource?: boolean;
    deleteOutputsOnTaskSuccess?: boolean;
  };
  onChange: (config: {
    mode: "single" | "separate";
    outputName?: string;
    singleGroupByParentDir?: boolean;
    format: "zip" | "tar" | "7z";
    password?: string;
    deleteSource?: boolean;
    deleteOutputsOnTaskSuccess?: boolean;
  }) => void;
}): JSX.Element {
  return (
    <div>
      <div className="form-row">
        <div className="form-group">
          <label>压缩模式</label>
          <select
            value={config.mode}
            onChange={(e) =>
              onChange({
                ...config,
                mode: e.target.value as "single" | "separate",
                ...(e.target.value === "separate"
                  ? { singleGroupByParentDir: false }
                  : { singleGroupByParentDir: true }),
              })
            }
          >
            <option value="single">单个压缩包</option>
            <option value="separate">分别压缩</option>
          </select>
        </div>
        <div className="form-group">
          <label>格式</label>
          <select
            value={config.format}
            onChange={(e) =>
              onChange({
                ...config,
                format: e.target.value as "zip" | "tar" | "7z",
              })
            }
          >
            <option value="zip">ZIP</option>
            <option value="tar">TAR</option>
            <option value="7z">7Z</option>
          </select>
        </div>
      </div>
      {config.mode === "single" && (
        <div className="form-row">
          <div className="form-group">
            <label>压缩包名称</label>
            <input
              value={config.outputName || ""}
              onChange={(e) =>
                onChange({ ...config, outputName: e.target.value })
              }
              placeholder={
                config.singleGroupByParentDir !== false
                  ? "留空则各包用所在父目录名"
                  : "如 archive-2026"
              }
            />
          </div>
          <div className="form-group">
            <label>压缩密码（可选）</label>
            <input
              type="password"
              value={config.password || ""}
              onChange={(e) =>
                onChange({ ...config, password: e.target.value })
              }
              placeholder="ZIP / 7Z 支持密码"
            />
          </div>
        </div>
      )}
      <div className="step-delete-options">
        <label>
          <input
            type="checkbox"
            checked={config.deleteSource ?? false}
            onChange={(e) =>
              onChange({ ...config, deleteSource: e.target.checked })
            }
          />
          <span>压缩后删源</span>
        </label>
        <label>
          <input
            type="checkbox"
            checked={config.deleteOutputsOnTaskSuccess ?? false}
            onChange={(e) =>
              onChange({
                ...config,
                deleteOutputsOnTaskSuccess: e.target.checked,
              })
            }
          />
          <span>任务成功后删包</span>
        </label>
        {config.mode === "single" && (
          <>
            <span className="step-delete-options-sep" aria-hidden />
            <label>
              <input
                type="checkbox"
                checked={config.singleGroupByParentDir !== false}
                onChange={(e) =>
                  onChange({
                    ...config,
                    singleGroupByParentDir: e.target.checked,
                  })
                }
                title="不同父目录各生成一个压缩包；名称见上方「压缩包名称」，留空则用父文件夹名"
              />
              <span>按父目录分包</span>
            </label>
          </>
        )}
      </div>
    </div>
  );
}

function DeleteConfigPanel({
  config,
  onChange,
}: {
  config: { permanent: boolean };
  onChange: (config: { permanent: boolean }) => void;
}): JSX.Element {
  return (
    <div
      className="form-group"
      style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <input
        type="checkbox"
        id={`permanent-${config.permanent}`}
        checked={config.permanent}
        onChange={(e) => onChange({ permanent: e.target.checked })}
        style={{ width: "auto" }}
      />
      <label htmlFor={`permanent-${config.permanent}`} style={{ margin: 0 }}>
        永久删除（不经过回收站）
      </label>
    </div>
  );
}
