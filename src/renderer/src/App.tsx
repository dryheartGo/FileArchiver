import {
  useCallback,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { Task } from "../../shared/types";
import { useTaskStore } from "./stores/useTaskStore";
import TaskList from "./components/TaskList";
import TaskEditor from "./components/TaskEditor";
import TaskDetail from "./components/TaskDetail";
import LogViewer from "./components/LogViewer";
import "./styles/app.css";

const SIDEBAR_WIDTH_KEY = "filearchiver.sidebarWidth";
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 560;
const SIDEBAR_DEFAULT = 300;

function readSidebarWidth(): number {
  if (typeof window === "undefined") return SIDEBAR_DEFAULT;
  const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY);
  const n = raw ? parseInt(raw, 10) : NaN;
  if (Number.isFinite(n) && n >= SIDEBAR_MIN && n <= SIDEBAR_MAX) return n;
  return SIDEBAR_DEFAULT;
}

type Store = ReturnType<typeof useTaskStore>;

function TaskWorkspace({
  task,
  store,
}: {
  task: Task;
  store: Store;
}): JSX.Element {
  const [logCollapsed, setLogCollapsed] = useState(true);
  return (
    <div className="task-workspace">
      <TaskDetail task={task} store={store} />
      <div className={`bottom-panel ${logCollapsed ? "collapsed" : ""}`}>
        <LogViewer
          taskId={task.id}
          store={store}
          collapsed={logCollapsed}
          onToggleCollapse={() => setLogCollapsed((prev) => !prev)}
        />
      </div>
    </div>
  );
}

function App(): JSX.Element {
  const store = useTaskStore();
  const selectedTask =
    store.tasks.find((t) => t.id === store.selectedTaskId) || null;
  const theme = store.settings?.theme ?? "dark";
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const onSidebarResizeStart = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sidebarWidth;
      const onMove = (ev: MouseEvent): void => {
        const next = Math.min(
          SIDEBAR_MAX,
          Math.max(SIDEBAR_MIN, startW + (ev.clientX - startX)),
        );
        setSidebarWidth(next);
      };
      const onUp = (): void => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        setSidebarWidth((w) => {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w));
          return w;
        });
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [sidebarWidth],
  );

  return (
    <div className="app">
      <aside
        className="sidebar"
        style={{
          width: sidebarWidth,
          minWidth: sidebarWidth,
          maxWidth: sidebarWidth,
        }}
      >
        <div className="sidebar-header">
          <div className="sidebar-header-top">
            <div className="sidebar-brand">
              <h1 className="logo">文件归档助手</h1>
              <div className="logo-sub">工作流引擎</div>
            </div>
            <div className="theme-switch" role="group" aria-label="界面主题">
              <button
                type="button"
                className={`theme-switch-btn ${theme === "dark" ? "active" : ""}`}
                onClick={() => void store.setTheme("dark")}
                aria-pressed={theme === "dark"}
              >
                暗色
              </button>
              <button
                type="button"
                className={`theme-switch-btn ${theme === "light" ? "active" : ""}`}
                onClick={() => void store.setTheme("light")}
                aria-pressed={theme === "light"}
              >
                亮色
              </button>
            </div>
          </div>
        </div>
        <TaskList store={store} />
      </aside>
      <div
        className="layout-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整任务列表宽度"
        onMouseDown={onSidebarResizeStart}
      />
      <main className="main-content">
        {selectedTask ? (
          <TaskWorkspace
            key={selectedTask.id}
            task={selectedTask}
            store={store}
          />
        ) : (
          <TaskEditor store={store} />
        )}
      </main>
    </div>
  );
}

export default App;
