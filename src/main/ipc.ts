import { ipcMain, dialog, BrowserWindow } from "electron";
import { taskManager } from "./core/taskManager";
import { fileWatcher } from "./core/fileWatcher";
import { logger } from "./core/logger";
import { workflowEngine } from "./core/workflowEngine";
import { promises as fs } from "fs";
import {
  Task,
  AppSettings,
  FilterConfig,
  FilterPreviewResult,
} from "../shared/types";
import { scanFolder } from "./core/fileScanner";
import { applyFilterConfig } from "./core/filterApply";
import { duplicateTaskFrom } from "./core/duplicateTask";
import { loadStore, saveStore, getStore } from "./store";

export async function initStore(): Promise<void> {
  const store = await loadStore();
  for (const task of store.tasks) {
    taskManager.addTask(task);
    if (task.mode === "watch" && task.enabled) {
      fileWatcher.watchTask(task);
    }
  }
}

function persistTasks(): void {
  saveStore({ tasks: taskManager.getAllTasks() }).catch(() => {
    // ignore
  });
}

taskManager.on("updated", persistTasks);
taskManager.on("deleted", persistTasks);

export function setupIpc(mainWindow: BrowserWindow): void {
  // Task CRUD
  ipcMain.handle(
    "task:create",
    async (_, taskData: Omit<Task, "id" | "createdAt" | "status">) => {
      const task: Task = {
        ...taskData,
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        status: "idle",
      };
      taskManager.addTask(task);
      if (task.mode === "watch" && task.enabled) {
        fileWatcher.watchTask(task);
      }
      persistTasks();
      return task;
    },
  );

  ipcMain.handle("task:update", async (_, task: Task) => {
    taskManager.updateTask(task);
    if (task.mode === "watch") {
      if (task.enabled) {
        fileWatcher.watchTask(task);
      } else {
        fileWatcher.unwatchTask(task.id);
      }
    }
    persistTasks();
    return task;
  });

  ipcMain.handle("task:delete", async (_, taskId: string) => {
    fileWatcher.unwatchTask(taskId);
    taskManager.deleteTask(taskId);
    persistTasks();
  });

  ipcMain.handle("task:list", async () => {
    return taskManager.getAllTasks();
  });

  ipcMain.handle("task:get", async (_, taskId: string) => {
    return taskManager.getTask(taskId) || null;
  });

  ipcMain.handle("task:duplicate", async (_, taskId: string) => {
    const source = taskManager.getTask(taskId);
    if (!source) {
      throw new Error("任务不存在");
    }
    const task = duplicateTaskFrom(source);
    taskManager.addTask(task);
    if (task.mode === "watch" && task.enabled) {
      fileWatcher.watchTask(task);
    }
    persistTasks();
    return task;
  });

  ipcMain.handle(
    "filter:preview",
    async (_, payload: { watchFolder: string; filter: FilterConfig }) => {
      const folder = payload.watchFolder?.trim();
      if (!folder) {
        throw new Error("请先填写监听目录");
      }
      try {
        await fs.access(folder);
      } catch {
        throw new Error("无法访问监听目录");
      }
      const files = await scanFolder(folder);
      const matched = applyFilterConfig(files, payload.filter);
      const result: FilterPreviewResult = {
        total: files.length,
        matched,
      };
      return result;
    },
  );

  // Task control
  ipcMain.handle("task:run", async (_, taskId: string) => {
    await taskManager.runTaskNow(taskId);
  });

  ipcMain.handle("task:stop", async (_, taskId: string) => {
    taskManager.stopTask(taskId);
  });

  ipcMain.handle("task:enable", async (_, taskId: string, enabled: boolean) => {
    taskManager.setEnabled(taskId, enabled);
    const t = taskManager.getTask(taskId);
    if (t?.mode === "watch") {
      if (enabled) {
        fileWatcher.watchTask(t);
      } else {
        fileWatcher.unwatchTask(taskId);
      }
    }
    persistTasks();
  });

  // Logs
  ipcMain.handle("log:list", async (_, taskId: string, runId?: string) => {
    return logger.getLogs(taskId, runId);
  });

  ipcMain.handle("log:clear", async (_, taskId: string) => {
    logger.clear(taskId);
  });

  // Settings
  ipcMain.handle("settings:get", async () => {
    return getStore().settings;
  });

  ipcMain.handle("settings:set", async (_, settings: Partial<AppSettings>) => {
    const current = getStore().settings;
    await saveStore({ settings: { ...current, ...settings } });
  });

  // Dialog
  ipcMain.handle("dialog:selectFolder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  // Forward events to renderer
  logger.on("log", (log) => {
    mainWindow.webContents.send("task:log", log);
  });

  workflowEngine.on("progress", (progress) => {
    mainWindow.webContents.send("task:progress", progress);
  });

  workflowEngine.on("completed", (data) => {
    mainWindow.webContents.send("task:completed", data);
  });

  taskManager.on("updated", (task) => {
    mainWindow.webContents.send("task:updated", task);
  });
}
