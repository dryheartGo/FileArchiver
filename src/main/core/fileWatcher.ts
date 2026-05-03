import chokidar from "chokidar";
import { Task } from "../../shared/types";
import { taskManager } from "./taskManager";
import { logger } from "./logger";

export class FileWatcher {
  private watchers = new Map<string, ReturnType<typeof chokidar.watch>>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private debounceMs = 2000;

  watchTask(task: Task): void {
    if (task.mode !== "watch") return;
    this.unwatchTask(task.id);

    const watcher = chokidar.watch(task.watchFolder, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
      /** 只监听 `watchFolder` 根目录下直接条目，不递归子目录 */
      depth: 0,
      awaitWriteFinish: {
        stabilityThreshold: 1000,
        pollInterval: 100,
      },
    });

    const trigger = (): void => {
      if (this.debounceTimers.has(task.id)) {
        clearTimeout(this.debounceTimers.get(task.id)!);
      }
      this.debounceTimers.set(
        task.id,
        setTimeout(() => {
          logger.log({
            taskId: task.id,
            runId: `${task.id}-watch-${Date.now()}`,
            timestamp: Date.now(),
            level: "info",
            message: "检测到目录变化，已触发任务执行",
          });
          taskManager.runTaskNow(task.id);
          this.debounceTimers.delete(task.id);
        }, this.debounceMs),
      );
    };

    watcher
      .on("add", trigger)
      .on("change", trigger)
      .on("unlink", trigger)
      .on("addDir", trigger)
      .on("unlinkDir", trigger);

    this.watchers.set(task.id, watcher);
  }

  unwatchTask(taskId: string): void {
    const watcher = this.watchers.get(taskId);
    if (watcher) {
      watcher.close();
      this.watchers.delete(taskId);
    }
    const timer = this.debounceTimers.get(taskId);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(taskId);
    }
  }

  clear(): void {
    for (const [taskId, watcher] of this.watchers) {
      watcher.close();
    }
    this.watchers.clear();
    for (const [taskId, timer] of this.debounceTimers) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }
}

export const fileWatcher = new FileWatcher();
