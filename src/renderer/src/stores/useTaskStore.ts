import { useState, useEffect, useCallback } from "react";
import {
  Task,
  LogEntry,
  TaskProgress,
  AppSettings,
} from "../../../shared/types";

export function useTaskStore() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [progress, setProgress] = useState<Map<string, TaskProgress>>(
    new Map(),
  );
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const refreshTasks = useCallback(async () => {
    const list = await window.electronAPI.task.list();
    setTasks(list);
  }, []);

  const refreshLogs = useCallback(async (taskId: string, runId?: string) => {
    const list = await window.electronAPI.log.list(taskId, runId);
    setLogs(list);
  }, []);

  const refreshSettings = useCallback(async () => {
    const s = await window.electronAPI.settings.get();
    setSettings(s);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void refreshTasks();
      void refreshSettings();
    });

    const unsubLog = window.electronAPI.on("task:log", (log: unknown) => {
      const entry = log as LogEntry;
      setLogs((prev) => [...prev, entry]);
    });

    const unsubProgress = window.electronAPI.on(
      "task:progress",
      (p: unknown) => {
        const progress = p as TaskProgress;
        setProgress((prev) => {
          const next = new Map(prev);
          next.set(progress.taskId, progress);
          return next;
        });
      },
    );

    const unsubCompleted = window.electronAPI.on(
      "task:completed",
      (data: unknown) => {
        const d = data as { taskId: string };
        refreshTasks();
        setProgress((prev) => {
          const next = new Map(prev);
          next.delete(d.taskId);
          return next;
        });
      },
    );

    const unsubUpdated = window.electronAPI.on(
      "task:updated",
      (task: unknown) => {
        const t = task as Task;
        setTasks((prev) => prev.map((x) => (x.id === t.id ? t : x)));
      },
    );

    return () => {
      unsubLog();
      unsubProgress();
      unsubCompleted();
      unsubUpdated();
    };
  }, [refreshTasks, refreshSettings]);

  const createTask = async (
    task: Omit<Task, "id" | "createdAt" | "status">,
  ) => {
    const t = await window.electronAPI.task.create(task);
    await refreshTasks();
    return t;
  };

  const updateTask = async (task: Task) => {
    const t = await window.electronAPI.task.update(task);
    await refreshTasks();
    return t;
  };

  const deleteTask = async (taskId: string) => {
    await window.electronAPI.task.delete(taskId);
    await refreshTasks();
    if (selectedTaskId === taskId) setSelectedTaskId(null);
  };

  const duplicateTask = useCallback(
    async (taskId: string) => {
      const t = await window.electronAPI.task.duplicate(taskId);
      await refreshTasks();
      setSelectedTaskId(t.id);
      return t;
    },
    [refreshTasks],
  );

  const runTask = async (taskId: string) => {
    await window.electronAPI.task.run(taskId);
  };

  const stopTask = async (taskId: string) => {
    await window.electronAPI.task.stop(taskId);
  };

  const enableTask = async (taskId: string, enabled: boolean) => {
    await window.electronAPI.task.enable(taskId, enabled);
    await refreshTasks();
  };

  const selectFolder = async () => {
    return await window.electronAPI.dialog.selectFolder();
  };

  const clearLogs = async (taskId: string) => {
    await window.electronAPI.log.clear(taskId);
    setLogs([]);
  };

  const setTheme = useCallback(
    async (theme: AppSettings["theme"]) => {
      await window.electronAPI.settings.set({ theme });
      await refreshSettings();
    },
    [refreshSettings],
  );

  return {
    tasks,
    logs,
    progress,
    settings,
    selectedTaskId,
    setSelectedTaskId,
    refreshTasks,
    refreshLogs,
    refreshSettings,
    setTheme,
    createTask,
    updateTask,
    deleteTask,
    duplicateTask,
    runTask,
    stopTask,
    enableTask,
    selectFolder,
    clearLogs,
  };
}
