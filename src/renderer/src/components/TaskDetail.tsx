import { useState, useRef } from "react";
import { Task } from "../../../shared/types";
import TaskEditor from "./TaskEditor";
import DeleteTaskPopover from "./DeleteTaskPopover";
import { taskUsesAutoSchedule } from "../taskSchedule";

interface Props {
  task: Task;
  store: {
    runTask: (taskId: string) => Promise<void>;
    stopTask: (taskId: string) => Promise<void>;
    enableTask: (taskId: string, enabled: boolean) => Promise<void>;
    deleteTask: (taskId: string) => Promise<void>;
    duplicateTask: (taskId: string) => Promise<Task>;
    updateTask: (task: Task) => Promise<Task>;
    selectFolder: () => Promise<string | null>;
    progress: Map<
      string,
      {
        status: string;
        currentStepIndex: number;
        totalSteps: number;
        message?: string;
      }
    >;
    setSelectedTaskId: (id: string | null) => void;
    tasks: Task[];
  };
}

const STEP_TYPE_ICONS: Record<string, string> = {
  filter: "🔍",
  move: "📁",
  extract: "📦",
  compress: "🗜️",
  delete: "🗑️",
};

const STEP_TYPE_LABELS: Record<string, string> = {
  filter: "筛选",
  move: "移动",
  extract: "解压",
  compress: "压缩",
  delete: "删除",
};

export default function TaskDetail({ task, store }: Props): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [deletePopoverOpen, setDeletePopoverOpen] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const progress = store.progress.get(task.id);
  const isRunning = progress?.status === "running" || task.status === "running";

  if (editing) {
    return (
      <TaskEditor
        store={{
          ...store,
          createTask: async () => task,
          selectedTaskId: task.id,
          setSelectedTaskId: store.setSelectedTaskId,
        }}
        editTask={task}
        onSaved={() => setEditing(false)}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <div className="task-detail">
      <div className="detail-header">
        <div>
          <div className="detail-title">{task.name}</div>
          <div className="detail-meta">
            <span>{task.watchFolder}</span>
            <span>•</span>
            <span>
              {task.mode === "watch"
                ? "实时监控"
                : task.mode === "schedule"
                  ? "定时执行"
                  : "单次执行"}
            </span>
            {task.scheduleInterval && <span>•</span>}
            {task.scheduleInterval && (
              <span>每 {task.scheduleInterval} 分钟</span>
            )}
            {taskUsesAutoSchedule(task) ? (
              <>
                <span>•</span>
                <span
                  title="仅控制监听与定时；不影响下方「执行一次」"
                  className={
                    task.enabled
                      ? "detail-meta-auto-on"
                      : "detail-meta-auto-off"
                  }
                >
                  自动调度：{task.enabled ? "开启" : "关闭"}
                </span>
              </>
            ) : (
              <>
                <span>•</span>
                <span title="单次任务无自动监听或定时，仅可手动执行">
                  仅手动执行
                </span>
              </>
            )}
          </div>
        </div>
        <div className="detail-actions">
          <button className="btn-secondary" onClick={() => setEditing(true)}>
            编辑
          </button>
          <button
            type="button"
            className="btn-secondary"
            title="复制为新任务（默认禁用，可再改名称与路径）"
            onClick={() => void store.duplicateTask(task.id)}
          >
            复制任务
          </button>
          {taskUsesAutoSchedule(task) && (
            <button
              type="button"
              className="btn-secondary"
              title="关闭后停止监听目录或定时触发；仍可使用「执行一次」"
              onClick={() => store.enableTask(task.id, !task.enabled)}
            >
              {task.enabled ? "关闭自动" : "开启自动"}
            </button>
          )}
          {isRunning ? (
            <button
              className="btn-stop"
              onClick={() => store.stopTask(task.id)}
            >
              停止
            </button>
          ) : (
            <button
              className="btn-run"
              title="立即运行一遍工作流（与自动调度无关）"
              onClick={() => store.runTask(task.id)}
            >
              ▶ 执行一次
            </button>
          )}
          <button
            ref={deleteBtnRef}
            type="button"
            className={`btn-icon detail-delete-btn ${deletePopoverOpen ? "detail-delete-btn--open" : ""}`}
            onClick={() => setDeletePopoverOpen((v) => !v)}
            style={{ color: "var(--error)" }}
            title="删除任务"
            aria-expanded={deletePopoverOpen}
            aria-haspopup="dialog"
          >
            🗑
          </button>
        </div>
        <DeleteTaskPopover
          open={deletePopoverOpen}
          taskName={task.name}
          anchorRef={deleteBtnRef}
          onCancel={() => setDeletePopoverOpen(false)}
          onConfirm={async () => {
            await store.deleteTask(task.id);
            setDeletePopoverOpen(false);
          }}
        />
      </div>

      {progress && (
        <div className="form-section form-section--compact">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 6,
            }}
          >
            <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              步骤 {progress.currentStepIndex + 1} / {progress.totalSteps}
            </span>
            <span style={{ fontSize: 12, color: "var(--accent-primary)" }}>
              {progress.message}
            </span>
          </div>
          <div className="progress-bar">
            <div
              className="progress-fill"
              style={{
                width: `${progress.totalSteps > 0 ? ((progress.currentStepIndex + 1) / progress.totalSteps) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="form-section">
        <div className="form-section-title">工作流管道</div>
        <div className="steps-pipeline">
          {task.steps.map((step, index) => {
            const isActive = progress?.currentStepIndex === index;
            const isCompleted = progress
              ? index < progress.currentStepIndex
              : false;
            return (
              <div key={step.id} className="pipeline-step">
                <div className="pipeline-step-connector">
                  <div
                    className={`pipeline-dot ${isActive ? "active" : ""} ${isCompleted ? "completed" : ""}`}
                  />
                  {index < task.steps.length - 1 && (
                    <div
                      className={`pipeline-line ${isCompleted ? "completed" : ""}`}
                    />
                  )}
                </div>
                <div className="pipeline-step-content">
                  <div
                    className={`pipeline-step-card ${isActive ? "active" : ""}`}
                  >
                    <div className="pipeline-step-name">
                      {STEP_TYPE_ICONS[step.type]} {step.name}
                    </div>
                    <div className="pipeline-step-type">
                      {STEP_TYPE_LABELS[step.type] || step.type}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
