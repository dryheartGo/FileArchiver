import type { Task } from "../../shared/types";

/** 启用/禁用仅作用于实时监控与定时执行；单次手动任务不受此项影响 */
export function taskUsesAutoSchedule(task: Pick<Task, "mode">): boolean {
  return task.mode === "watch" || task.mode === "schedule";
}
