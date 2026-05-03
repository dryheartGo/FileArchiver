import { promises as fs } from "fs";
import * as path from "path";
import { logger } from "./logger";

/** 去重并按路径长度降序，先删深层路径再删祖先，避免嵌套重复删除报错 */
export function mergeAndSortOutputPaths(paths: string[]): string[] {
  const norm = paths.map((p) => path.normalize(p));
  const unique = [...new Set(norm)];
  unique.sort((a, b) => b.length - a.length);
  return unique;
}

export async function removeDeferredOutputsQuiet(
  paths: string[],
  taskId: string,
  runId: string,
): Promise<void> {
  const sorted = mergeAndSortOutputPaths(paths);
  for (const targetPath of sorted) {
    try {
      const st = await fs.stat(targetPath);
      if (st.isDirectory()) {
        await fs.rm(targetPath, { recursive: true, force: true });
      } else {
        await fs.unlink(targetPath);
      }
      logger.log({
        taskId,
        runId,
        timestamp: Date.now(),
        level: "info",
        message: `任务完成后已删除产出物：${targetPath}`,
      });
    } catch (e) {
      logger.log({
        taskId,
        runId,
        timestamp: Date.now(),
        level: "warn",
        message: `任务完成后删除产出物失败（可能已被删除）：${targetPath}，${(e as Error).message}`,
      });
    }
  }
}
