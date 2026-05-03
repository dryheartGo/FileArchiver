import { LogEntry } from "../../shared/types";
import { EventEmitter } from "events";

export class Logger extends EventEmitter {
  private logs: Map<string, LogEntry[]> = new Map();
  private maxEntries = 5000;

  log(entry: Omit<LogEntry, "id">): LogEntry {
    const log: LogEntry = {
      ...entry,
      id: `${entry.runId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };

    const key = `${entry.taskId}-${entry.runId}`;
    if (!this.logs.has(key)) {
      this.logs.set(key, []);
    }
    const list = this.logs.get(key)!;
    list.push(log);
    if (list.length > this.maxEntries) {
      list.shift();
    }

    this.emit("log", log);
    return log;
  }

  getLogs(taskId: string, runId?: string): LogEntry[] {
    if (runId) {
      return this.logs.get(`${taskId}-${runId}`) || [];
    }
    const result: LogEntry[] = [];
    for (const [key, list] of this.logs) {
      if (key.startsWith(`${taskId}-`)) {
        result.push(...list);
      }
    }
    return result.sort((a, b) => a.timestamp - b.timestamp);
  }

  clear(taskId: string): void {
    for (const key of this.logs.keys()) {
      if (key.startsWith(`${taskId}-`)) {
        this.logs.delete(key);
      }
    }
  }
}

export const logger = new Logger();
