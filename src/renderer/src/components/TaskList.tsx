import { useRef, useState } from "react";
import { Task, TaskProgress } from "../../../shared/types";
import DeleteTaskPopover from "./DeleteTaskPopover";
import { taskUsesAutoSchedule } from "../taskSchedule";

interface Props {
  store: {
    tasks: Task[];
    progress: Map<string, TaskProgress>;
    selectedTaskId: string | null;
    setSelectedTaskId: (id: string | null) => void;
    duplicateTask: (taskId: string) => Promise<Task>;
    deleteTask: (taskId: string) => Promise<void>;
  };
}

function formatTime(ts?: number): string {
  if (!ts) return "-";
  const d = new Date(ts);
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function getStatusClass(status: string): string {
  switch (status) {
    case "running":
      return "status-running";
    case "error":
      return "status-error";
    default:
      return "status-idle";
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case "running":
      return "运行中";
    case "error":
      return "异常";
    case "completed":
      return "已完成";
    case "paused":
      return "已暂停";
    default:
      return "空闲";
  }
}

function TaskModeChip({ task }: { task: Task }): JSX.Element {
  if (task.mode === "once") {
    return (
      <span
        className="task-item-chip task-item-chip--mode-once"
        title="仅手动执行一次"
      >
        手动
      </span>
    );
  }
  if (task.mode === "watch") {
    return (
      <span
        className="task-item-chip task-item-chip--mode-watch"
        title="文件夹变动触发"
      >
        实时
      </span>
    );
  }
  return (
    <span
      className="task-item-chip task-item-chip--mode-schedule"
      title={`每 ${task.scheduleInterval ?? "?"} 分钟`}
    >
      定时 {task.scheduleInterval ?? "—"}′
    </span>
  );
}

function TaskAutoChip({ task }: { task: Task }): JSX.Element | null {
  if (!taskUsesAutoSchedule(task)) return null;
  const on = task.enabled;
  return (
    <span
      className={`task-item-chip ${on ? "task-item-chip--auto-on" : "task-item-chip--auto-off"}`}
      title={
        on
          ? "自动监听或定时已开启"
          : "已暂停自动监听/定时；详情中仍可「执行一次」"
      }
    >
      自动·{on ? "开" : "关"}
    </span>
  );
}

function TaskListRow({
  task,
  selected,
  isRunning,
  displayStatus,
  progress,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  task: Task;
  selected: boolean;
  isRunning: boolean;
  displayStatus: string;
  progress: TaskProgress | undefined;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => Promise<void>;
}): JSX.Element {
  const [deletePopoverOpen, setDeletePopoverOpen] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  return (
    <div
      className={`task-item ${selected ? "selected" : ""} ${isRunning ? "running" : ""} animate-fade-in`}
      onClick={onSelect}
    >
      <div className="task-item-head">
        <div className="task-item-head-main">
          <div className="task-item-title-line">
            <span className="task-item-name">{task.name}</span>
          </div>
          <div className="task-item-badges">
            <TaskModeChip task={task} />
            <TaskAutoChip task={task} />
          </div>
          <p className="task-item-path" title={task.watchFolder}>
            {task.watchFolder}
          </p>
          {task.lastRunAt && (
            <div className="task-item-foot">
              <span className="task-item-foot-item">
                上次 {formatTime(task.lastRunAt)}
              </span>
            </div>
          )}
        </div>
        <div className="task-item-head-aside">
          <span className={`task-item-status ${getStatusClass(displayStatus)}`}>
            {getStatusLabel(displayStatus)}
          </span>
          <div className="task-item-actions">
            <button
              type="button"
              className="task-item-action-btn"
              title="复制为新任务"
              aria-label="复制为新任务"
              onClick={(e) => {
                e.stopPropagation();
                void onDuplicate();
              }}
            >
              复制
            </button>
            <button
              ref={deleteBtnRef}
              type="button"
              className={`task-item-action-btn task-item-action-btn--danger ${deletePopoverOpen ? "task-item-action-btn--active" : ""}`}
              title="删除任务"
              aria-label="删除任务"
              aria-expanded={deletePopoverOpen}
              aria-haspopup="dialog"
              onClick={(e) => {
                e.stopPropagation();
                setDeletePopoverOpen((v) => !v);
              }}
            >
              删除
            </button>
          </div>
        </div>
      </div>
      <DeleteTaskPopover
        open={deletePopoverOpen}
        taskName={task.name}
        anchorRef={deleteBtnRef}
        onCancel={() => setDeletePopoverOpen(false)}
        onConfirm={async () => {
          await onDelete();
          setDeletePopoverOpen(false);
        }}
      />
      {progress && (
        <div className="progress-bar task-item-progress">
          <div
            className="progress-fill"
            style={{
              width: `${progress.totalSteps > 0 ? ((progress.currentStepIndex + 1) / progress.totalSteps) * 100 : 0}%`,
            }}
          />
        </div>
      )}
    </div>
  );
}

export default function TaskList({ store }: Props): JSX.Element {
  const {
    tasks,
    progress,
    selectedTaskId,
    setSelectedTaskId,
    duplicateTask,
    deleteTask,
  } = store;

  return (
    <div className="task-list">
      <div className="task-list-header">
        <span className="task-count">{tasks.length} 个任务</span>
        <button
          className="btn-new-task"
          onClick={() => setSelectedTaskId(null)}
        >
          + 新建任务
        </button>
      </div>
      {tasks.map((task) => {
        const prog = progress.get(task.id);
        const isRunning =
          prog?.status === "running" || task.status === "running";
        const displayStatus = isRunning ? "running" : task.status;
        return (
          <TaskListRow
            key={task.id}
            task={task}
            selected={selectedTaskId === task.id}
            isRunning={isRunning}
            displayStatus={displayStatus}
            progress={prog}
            onSelect={() => setSelectedTaskId(task.id)}
            onDuplicate={() => duplicateTask(task.id)}
            onDelete={() => deleteTask(task.id)}
          />
        );
      })}
      {tasks.length === 0 && (
        <div className="log-empty">暂无任务，点击上方按钮创建</div>
      )}
    </div>
  );
}
