import { Task, TaskStatus } from "../../shared/types";
import { workflowEngine } from "./workflowEngine";
import { EventEmitter } from "events";

export class TaskManager extends EventEmitter {
  private tasks: Map<string, Task> = new Map();
  private schedules: Map<string, NodeJS.Timeout> = new Map();
  private running = new Set<string>();

  addTask(task: Task): void {
    this.tasks.set(task.id, task);
    if (task.enabled) {
      this.startTask(task.id);
    }
    this.emit("updated", task);
  }

  updateTask(task: Task): void {
    const existing = this.tasks.get(task.id);
    if (!existing) return;

    const wasEnabled = existing.enabled;
    this.tasks.set(task.id, task);

    if (wasEnabled && !task.enabled) {
      this.stopTask(task.id);
    } else if (!wasEnabled && task.enabled) {
      this.startTask(task.id);
    } else if (task.enabled) {
      // Restart if config changed
      this.stopTask(task.id);
      this.startTask(task.id);
    }

    this.emit("updated", task);
  }

  deleteTask(taskId: string): void {
    this.stopTask(taskId);
    this.tasks.delete(taskId);
    this.emit("deleted", taskId);
  }

  getTask(taskId: string): Task | undefined {
    return this.tasks.get(taskId);
  }

  getAllTasks(): Task[] {
    return Array.from(this.tasks.values());
  }

  async runTaskNow(taskId: string): Promise<void> {
    const task = this.tasks.get(taskId);
    if (!task || this.running.has(taskId)) return;

    this.running.add(taskId);
    task.status = "running";
    this.emit("updated", task);

    try {
      await workflowEngine.runTask(task);
    } finally {
      this.running.delete(taskId);
      task.status = "idle";
      task.lastRunAt = Date.now();
      this.emit("updated", task);
    }
  }

  startTask(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task || !task.enabled) return;

    this.stopTask(taskId);

    if (task.mode === "watch") {
      // Watch mode runs on file changes, handled externally
      task.status = "idle";
    } else if (task.mode === "schedule" && task.scheduleInterval) {
      const interval = task.scheduleInterval * 60 * 1000;
      task.nextRunAt = Date.now() + interval;
      const timer = setInterval(() => {
        task.nextRunAt = Date.now() + interval;
        this.runTaskNow(taskId);
      }, interval);
      this.schedules.set(taskId, timer);
      task.status = "idle";
    } else if (task.mode === "once") {
      task.status = "idle";
    }

    this.emit("updated", task);
  }

  stopTask(taskId: string): void {
    workflowEngine.requestStopTask(taskId);

    const timer = this.schedules.get(taskId);
    if (timer) {
      clearInterval(timer);
      this.schedules.delete(taskId);
    }

    const task = this.tasks.get(taskId);
    if (task) {
      task.status = "idle";
      task.nextRunAt = undefined;
      this.emit("updated", task);
    }
  }

  setEnabled(taskId: string, enabled: boolean): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    task.enabled = enabled;
    if (enabled) {
      this.startTask(taskId);
    } else {
      this.stopTask(taskId);
    }
    this.emit("updated", task);
  }
}

export const taskManager = new TaskManager();
