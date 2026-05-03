import { Task, WorkflowStep } from "../../shared/types";

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 深拷贝任务并生成新 id，用于「复制任务」；新任务默认禁用，避免与源任务同时自动触发。
 */
export function duplicateTaskFrom(source: Task): Task {
  const steps: WorkflowStep[] = source.steps.map((step) => {
    const config = structuredClone(step.config);
    if (config.filter?.conditions?.length) {
      config.filter.conditions = config.filter.conditions.map((c) => ({
        ...c,
        id: newId("cond"),
      }));
    }
    return {
      ...step,
      id: newId("step"),
      config,
    };
  });

  return {
    ...source,
    id: newId("task"),
    name: `${source.name} 副本`,
    steps,
    status: "idle",
    createdAt: Date.now(),
    lastRunAt: undefined,
    nextRunAt: undefined,
    enabled: false,
  };
}
