import {
  Task,
  FileItem,
  TaskRun,
  ExecutionContext,
  TaskProgressStatus,
} from "../../shared/types";
import { executeStep } from "./stepEngine";
import { scanFolder } from "./fileScanner";
import { logger } from "./logger";
import { removeDeferredOutputsQuiet } from "./taskOutputCleanup";
import { EventEmitter } from "events";

const STEP_TYPE_LABELS: Record<string, string> = {
  filter: "筛选",
  move: "移动",
  extract: "解压",
  compress: "压缩",
  delete: "删除",
};

function finalProgressPayload(
  task: Task,
  run: TaskRun,
  runId: string,
): {
  taskId: string;
  runId: string;
  status: TaskProgressStatus;
  currentStepIndex: number;
  totalSteps: number;
  currentFileCount: number;
  message: string;
} {
  const status: TaskProgressStatus =
    run.status === "completed"
      ? "completed"
      : run.status === "stopped"
        ? "stopped"
        : run.status === "error"
          ? "error"
          : "idle";
  const message =
    run.status === "completed"
      ? "已完成"
      : run.status === "stopped"
        ? "已停止"
        : "执行失败";
  return {
    taskId: task.id,
    runId,
    status,
    currentStepIndex: run.currentStepIndex,
    totalSteps: task.steps.length,
    currentFileCount: run.currentFiles.length,
    message,
  };
}

export class WorkflowEngine extends EventEmitter {
  private activeRuns = new Map<string, TaskRun>();
  /** 当前正在执行的任务 id（同一任务同一时刻最多一次运行） */
  private activeRunByTaskId = new Map<string, string>();
  /** 用户请求停止的任务 id */
  private cancelTaskIds = new Set<string>();

  /** 由 TaskManager.stopTask 调用：请求中断当前运行（在步骤间隙生效）。 */
  requestStopTask(taskId: string): void {
    if (this.activeRunByTaskId.has(taskId)) {
      this.cancelTaskIds.add(taskId);
    }
  }

  async runTask(task: Task): Promise<TaskRun> {
    const runId = `${task.id}-${Date.now()}`;
    const run: TaskRun = {
      runId,
      taskId: task.id,
      startedAt: Date.now(),
      status: "running",
      currentStepIndex: 0,
      totalSteps: task.steps.length,
      currentFiles: [],
      logs: [],
    };

    this.activeRuns.set(runId, run);
    this.activeRunByTaskId.set(task.id, runId);

    logger.log({
      taskId: task.id,
      runId,
      timestamp: Date.now(),
      level: "info",
      message: `任务开始执行：${task.name}`,
    });

    this.emit("progress", {
      taskId: task.id,
      runId,
      status: "running",
      currentStepIndex: 0,
      totalSteps: task.steps.length,
      currentFileCount: 0,
      message: "正在扫描文件夹...",
    });

    try {
      const files = await scanFolder(task.watchFolder);
      let currentFiles: FileItem[] = files;

      logger.log({
        taskId: task.id,
        runId,
        timestamp: Date.now(),
        level: "info",
        message: `扫描完成：${task.watchFolder}，共 ${files.length} 项`,
      });

      let cancelled = false;
      const deferredOutputPaths: string[] = [];

      if (this.cancelTaskIds.has(task.id)) {
        cancelled = true;
      } else {
        const ctx: ExecutionContext = {
          taskId: task.id,
          runId,
          files: currentFiles,
          currentIndex: 0,
        };

        for (let i = 0; i < task.steps.length; i++) {
          if (this.cancelTaskIds.has(task.id)) {
            cancelled = true;
            break;
          }

          const step = task.steps[i];
          run.currentStepIndex = i;
          run.currentFiles = currentFiles;

          this.emit("progress", {
            taskId: task.id,
            runId,
            status: "running",
            currentStepIndex: i,
            totalSteps: task.steps.length,
            currentFileCount: currentFiles.length,
            message: `正在执行步骤：${step.name}`,
          });

          logger.log({
            taskId: task.id,
            runId,
            stepId: step.id,
            timestamp: Date.now(),
            level: "info",
            message: `步骤 ${i + 1}/${task.steps.length}：${step.name}（${STEP_TYPE_LABELS[step.type] || step.type}）`,
          });

          const result = await executeStep(step, currentFiles, ctx);
          ctx.currentIndex = i + 1;

          if (!result.success) {
            throw new Error(result.message || `Step ${step.name} failed`);
          }

          if (result.deferredOutputPaths?.length) {
            deferredOutputPaths.push(...result.deferredOutputPaths);
          }

          currentFiles = result.files;
          ctx.files = currentFiles;
        }
      }

      if (cancelled) {
        run.status = "stopped";
        run.endedAt = Date.now();
        run.currentFiles = currentFiles;

        logger.log({
          taskId: task.id,
          runId,
          timestamp: Date.now(),
          level: "info",
          message: `任务已停止：${task.name}`,
        });

        this.emit("progress", finalProgressPayload(task, run, runId));
        this.emit("completed", { taskId: task.id, runId, success: false });
      } else {
        run.status = "completed";
        run.endedAt = Date.now();
        run.currentFiles = currentFiles;

        if (deferredOutputPaths.length > 0) {
          await removeDeferredOutputsQuiet(deferredOutputPaths, task.id, runId);
        }

        logger.log({
          taskId: task.id,
          runId,
          timestamp: Date.now(),
          level: "info",
          message: `任务执行完成：${task.name}`,
        });

        this.emit("progress", finalProgressPayload(task, run, runId));
        this.emit("completed", { taskId: task.id, runId, success: true });
      }
    } catch (e) {
      run.status = "error";
      run.endedAt = Date.now();

      logger.log({
        taskId: task.id,
        runId,
        timestamp: Date.now(),
        level: "error",
        message: `任务执行失败：${(e as Error).message}`,
      });

      this.emit("progress", finalProgressPayload(task, run, runId));
      this.emit("completed", { taskId: task.id, runId, success: false });
    } finally {
      this.activeRunByTaskId.delete(task.id);
      this.cancelTaskIds.delete(task.id);
      this.activeRuns.delete(runId);
    }

    return run;
  }

  getActiveRun(runId: string): TaskRun | undefined {
    return this.activeRuns.get(runId);
  }

  clearRun(runId: string): void {
    this.activeRuns.delete(runId);
  }
}

export const workflowEngine = new WorkflowEngine();
