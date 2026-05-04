import {
  FileItem,
  StepResult,
  WorkflowStep,
  OverwriteMode,
  ExecutionContext,
  CompressConfig,
} from "../../shared/types";
import { applyFilterConfig } from "./filterApply";
import { promises as fs, createReadStream } from "fs";
import * as path from "path";
import { spawn } from "child_process";
import * as tar from "tar";
import * as unzipper from "unzipper";
import { path7za } from "7zip-bin";
import { logger } from "./logger";
import { scanFolderRecursive } from "./fileScanner";
import {
  readArchiveProbe,
  resolveArchiveFormat,
  canFallbackTo7z,
  type DetectedArchiveFormat,
} from "./archiveFormat";
import { createExtractorFromFile } from "node-unrar-js";

async function executeFilter(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  const config = step.config.filter!;
  const operatorLabel = config.operator === "and" ? "且" : "或";
  const filtered = applyFilterConfig(files, config);
  const matchedNorm = new Set(
    filtered.map((f) => path.normalize(f.path)),
  );

  logger.log({
    taskId: ctx.taskId,
    runId: ctx.runId,
    stepId: step.id,
    timestamp: Date.now(),
    level: "info",
    message: `筛选结果：${files.length} -> ${filtered.length}（${operatorLabel}，共 ${config.conditions.length} 条条件）`,
    detail: {
      kind: "filter-result",
      items: files.map((f) => ({
        path: f.path,
        name: f.name,
        isDirectory: f.isDirectory,
        matched: matchedNorm.has(path.normalize(f.path)),
      })),
    },
  });

  return { success: true, files: filtered };
}

async function ensureDir(dirPath: string): Promise<void> {
  try {
    await fs.mkdir(dirPath, { recursive: true });
  } catch {
    // ignore
  }
}

async function safeDest(
  destPath: string,
  overwrite: OverwriteMode,
): Promise<string | null> {
  try {
    await fs.access(destPath);
    if (overwrite === "skip") {
      return null;
    }
  } catch {
    // dest does not exist, ok
  }
  return destPath;
}

async function run7zCommand(args: string[], cwd?: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(path7za, args, { cwd, windowsHide: true });
    let stderr = "";
    let stdout = "";

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      const detail = stderr.trim() || stdout.trim() || `7z 退出码 ${code}`;
      reject(new Error(detail));
    });
  });
}

/** ZIP / 7Z / TAR 写入走 7za，避免 Node 侧整包进内存 */
async function run7zCreateArchive(
  format: "zip" | "7z" | "tar",
  archivePath: string,
  fileEntries: string[],
  cwd: string | undefined,
  password?: string,
): Promise<void> {
  const typeFlag =
    format === "zip" ? "-tzip" : format === "7z" ? "-t7z" : "-ttar";
  const args = ["a", typeFlag, "-y", archivePath, ...fileEntries];
  if (password && format !== "tar") {
    args.push(`-p${password}`);
  }
  await run7zCommand(args, cwd);
}

function buildArchiveEntries(files: FileItem[]): {
  cwd?: string;
  entries: string[];
} {
  if (files.length === 0) {
    return { entries: [] };
  }

  const baseDir = path.dirname(files[0].path);
  const relativeEntries = files.map((f) => path.relative(baseDir, f.path));
  const hasParentRef = relativeEntries.some((entry) => entry.startsWith(".."));
  if (hasParentRef) {
    return { entries: files.map((f) => f.path) };
  }

  return { cwd: baseDir, entries: relativeEntries };
}

function groupFilesByParentDirectory(files: FileItem[]): Map<string, FileItem[]> {
  const m = new Map<string, FileItem[]>();
  for (const f of files) {
    const parent = path.normalize(path.dirname(f.path));
    const arr = m.get(parent);
    if (arr) {
      arr.push(f);
    } else {
      m.set(parent, [f]);
    }
  }
  return m;
}

/** 在父目录内生成压缩包时的默认主文件名（不含扩展名） */
function defaultArchiveBaseNameForParentDir(parentDir: string): string {
  let norm = path.normalize(parentDir);
  while (
    norm.length > 1 &&
    (norm.endsWith(path.sep) || norm.endsWith("/") || norm.endsWith("\\"))
  ) {
    norm = norm.slice(0, -1);
  }
  const base = path.basename(norm);
  if (base && base !== "." && base !== "..") {
    return base;
  }
  const drive = norm.match(/^([a-zA-Z]):$/);
  if (drive) {
    return `${drive[1].toUpperCase()}-盘`;
  }
  return "archive";
}

/**
 * 写入一个压缩包并返回最终路径。
 * 单条目时使用与「分别压缩」相同的包内路径布局；多条目时使用与「单个压缩包」相同。
 */
async function createCompressedArchive(
  files: FileItem[],
  outputDir: string,
  outputBaseName: string,
  config: CompressConfig,
): Promise<string> {
  if (files.length === 0) {
    throw new Error("没有可压缩的文件");
  }

  await ensureDir(outputDir);

  const outputPath = path.join(outputDir, `${outputBaseName}.${config.format}`);
  const finalPath =
    (await safeDest(
      outputPath,
      config.password ? "overwrite" : "overwrite",
    )) || outputPath;

  if (config.format === "zip" || config.format === "7z" || config.format === "tar") {
    if (files.length === 1) {
      const file = files[0];
      await run7zCreateArchive(
        config.format,
        finalPath,
        [file.name],
        path.dirname(file.path),
        config.password,
      );
    } else {
      const { cwd, entries } = buildArchiveEntries(files);
      if (entries.length === 0) {
        throw new Error("没有可压缩的文件");
      }
      await run7zCreateArchive(
        config.format,
        finalPath,
        entries,
        cwd,
        config.password,
      );
    }
  }

  return finalPath;
}

async function executeMove(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  const config = step.config.move!;
  const movedFiles: FileItem[] = [];
  await ensureDir(config.destination);

  for (const file of files) {
    const destPath = path.join(config.destination, file.name);
    const finalDest = await safeDest(destPath, config.overwrite);
    if (finalDest === null) {
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "warn",
        message: `跳过移动（目标已存在）：${file.path}`,
      });
      continue;
    }

    try {
      await fs.rename(file.path, finalDest);
      movedFiles.push({ ...file, path: finalDest });
    } catch (e) {
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "error",
        message: `移动失败：${file.path} -> ${finalDest}，${(e as Error).message}`,
      });
    }
  }

  return { success: true, files: movedFiles };
}

function getExtractDir(filePath: string, mode: "current" | "separate"): string {
  const dir = path.dirname(filePath);
  if (mode === "current") {
    return dir;
  }
  const baseName = path.basename(filePath, path.extname(filePath));
  return path.join(dir, baseName);
}

async function extractTar(filePath: string, destDir: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const input = createReadStream(filePath);
    const unpack = tar.x({ cwd: destDir });
    input.pipe(unpack);
    unpack.once("finish", () => resolve());
    unpack.once("error", reject);
    input.once("error", reject);
  });
}

async function extract7z(
  filePath: string,
  destDir: string,
  password?: string,
): Promise<void> {
  const args = ["x", "-y", filePath, `-o${destDir}`];
  if (password) {
    args.push(`-p${password}`);
  }
  await run7zCommand(args);
}

/** ZIP：读流 + unzipper 写出，失败再交给 7za（主进程不整包进内存） */
async function extractZipStreaming(
  filePath: string,
  destDir: string,
  password?: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath).pipe(
      unzipper.Extract({ path: destDir, ...(password ? { password } : {}) }),
    );
    stream.once("close", resolve);
    stream.once("error", reject);
  });
}

async function extractRarWithNodeUnrar(
  filePath: string,
  destDir: string,
  password: string,
): Promise<void> {
  const extractor = await createExtractorFromFile({
    filepath: filePath,
    targetPath: destDir,
    password,
  });
  const { files } = extractor.extract({ password });
  for (const _ of files) {
    /* 迭代以完成写盘 */
  }
}

/** 按识别出的格式解压；必要时回退到 7za（RAR 除外）。 */
async function extractArchiveBody(
  filePath: string,
  destDir: string,
  format: DetectedArchiveFormat,
  password?: string,
): Promise<void> {
  const pwd = password ?? "";

  const runPrimary = async (): Promise<void> => {
    switch (format) {
      case "zip":
        try {
          await extractZipStreaming(filePath, destDir, pwd);
        } catch {
          await extract7z(filePath, destDir, pwd);
        }
        return;
      case "sevenZip":
      case "xz":
      case "bzip2":
        await extract7z(filePath, destDir, pwd);
        return;
      case "rar":
        await extractRarWithNodeUnrar(filePath, destDir, pwd);
        return;
      case "gzip":
      case "tar":
        await extractTar(filePath, destDir);
        return;
      case "unknown":
        await extract7z(filePath, destDir, pwd);
        return;
      default: {
        const _exhaustive: never = format;
        throw new Error(`未处理的格式：${_exhaustive}`);
      }
    }
  };

  try {
    await runPrimary();
  } catch (firstError) {
    if (!canFallbackTo7z(format)) {
      throw firstError;
    }
    try {
      await extract7z(filePath, destDir, pwd);
    } catch {
      throw firstError;
    }
  }
}

/** 步骤内「删除源」：失败仅记日志，不中断任务。 */
async function removeSourcePathQuiet(
  targetPath: string,
  isDirectory: boolean,
  ctx: ExecutionContext,
  stepId: string,
  okMessage: string,
): Promise<void> {
  try {
    if (isDirectory) {
      await fs.rm(targetPath, { recursive: true });
    } else {
      await fs.unlink(targetPath);
    }
    logger.log({
      taskId: ctx.taskId,
      runId: ctx.runId,
      stepId,
      timestamp: Date.now(),
      level: "info",
      message: okMessage,
    });
  } catch (e) {
    logger.log({
      taskId: ctx.taskId,
      runId: ctx.runId,
      stepId,
      timestamp: Date.now(),
      level: "error",
      message: `删除源失败：${targetPath}，${(e as Error).message}`,
    });
  }
}

/**
 * 从列表中移除已解压的压缩包，追加解压目录下相对解压前新增的文件/文件夹项（仅 `destDir` 下的一级，不展开子目录内文件）。
 */
async function executeExtract(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  const config = step.config.extract!;
  const resultFiles: FileItem[] = [];
  const deferredOutputPaths: string[] = [];

  for (const file of files) {
    if (file.isDirectory) {
      resultFiles.push(file);
      continue;
    }

    const destDir = getExtractDir(file.path, config.mode);
    await ensureDir(destDir);

    const head = await readArchiveProbe(file.path);
    const format = resolveArchiveFormat(head, file.name);

    if (format === "unknown") {
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "info",
        message: `无法识别压缩类型，将用 7za 尝试解压：${file.path}`,
      });
    }

    const itemsBefore = await scanFolderRecursive(destDir);
    const beforeSet = new Set(itemsBefore.map((i) => path.normalize(i.path)));

    try {
      await extractArchiveBody(file.path, destDir, format, config.password);

      const itemsAfter = await scanFolderRecursive(destDir);
      const newItems = itemsAfter
        .filter((i) => !beforeSet.has(path.normalize(i.path)))
        .sort((a, b) => a.path.localeCompare(b.path));
      const destNorm = path.normalize(destDir);
      const topLevelNew = newItems.filter(
        (i) => path.dirname(path.normalize(i.path)) === destNorm,
      );
      resultFiles.push(...topLevelNew);

      if (config.deleteOutputsOnTaskSuccess) {
        for (const item of topLevelNew) {
          deferredOutputPaths.push(item.path);
        }
      }

      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "info",
        message: `解压完成（${
          format === "unknown" ? "7z-兜底" : format
        }）：${file.path} -> ${destDir}，新增（一级）${topLevelNew.length} 项`,
      });

      if (config.deleteSource) {
        await removeSourcePathQuiet(
          file.path,
          false,
          ctx,
          step.id,
          `解压后已删除源压缩包：${file.path}`,
        );
      }
    } catch (e) {
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "error",
        message: `解压失败：${file.path}，${(e as Error).message}`,
      });
    }
  }

  return {
    success: true,
    files: resultFiles,
    deferredOutputPaths:
      deferredOutputPaths.length > 0 ? deferredOutputPaths : undefined,
  };
}

/** 输出列表仅包含生成的压缩包，不包含参与压缩的源 FileItem。 */
async function executeCompress(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  const config = step.config.compress!;
  const resultFiles: FileItem[] = [];
  const deferredOutputPaths: string[] = [];

  if (files.length === 0) {
    logger.log({
      taskId: ctx.taskId,
      runId: ctx.runId,
      stepId: step.id,
      timestamp: Date.now(),
      level: "warn",
      message: "压缩步骤跳过：没有输入文件",
    });
    return { success: true, files: [] };
  }

  const recordSuccess = async (
    finalPath: string,
    bundle: FileItem[],
    infoMessage: string,
  ): Promise<void> => {
    resultFiles.push({
      path: finalPath,
      name: path.basename(finalPath),
      isDirectory: false,
      size: (await fs.stat(finalPath)).size,
      modifiedAt: Date.now(),
    });

    if (config.deleteOutputsOnTaskSuccess) {
      deferredOutputPaths.push(finalPath);
    }

    logger.log({
      taskId: ctx.taskId,
      runId: ctx.runId,
      stepId: step.id,
      timestamp: Date.now(),
      level: "info",
      message: infoMessage,
    });

    if (config.deleteSource) {
      for (const src of bundle) {
        await removeSourcePathQuiet(
          src.path,
          src.isDirectory,
          ctx,
          step.id,
          `压缩后已删除源：${src.path}`,
        );
      }
    }
  };

  if (config.mode === "single") {
    if (config.singleGroupByParentDir !== false) {
      const groups = groupFilesByParentDirectory(files);
      const sortedParents = [...groups.keys()].sort((a, b) =>
        a.localeCompare(b),
      );
      for (const parent of sortedParents) {
        const bundle = groups.get(parent)!;
        const custom = config.outputName?.trim();
        const baseName =
          custom && custom.length > 0
            ? custom
            : defaultArchiveBaseNameForParentDir(parent);
        try {
          const finalPath = await createCompressedArchive(
            bundle,
            parent,
            baseName,
            config,
          );
          await recordSuccess(
            finalPath,
            bundle,
            `已按父目录压缩：${finalPath}（含 ${bundle.length} 项）`,
          );
        } catch (e) {
          logger.log({
            taskId: ctx.taskId,
            runId: ctx.runId,
            stepId: step.id,
            timestamp: Date.now(),
            level: "error",
            message: `压缩失败（${parent}）：${(e as Error).message}`,
          });
        }
      }
    } else {
      const outputDir = path.dirname(files[0].path);
      const outputName = config.outputName || `archive-${Date.now()}`;
      try {
        const finalPath = await createCompressedArchive(
          files,
          outputDir,
          outputName,
          config,
        );
        await recordSuccess(
          finalPath,
          files,
          `已压缩为单个文件：${finalPath}`,
        );
      } catch (e) {
        logger.log({
          taskId: ctx.taskId,
          runId: ctx.runId,
          stepId: step.id,
          timestamp: Date.now(),
          level: "error",
          message: `压缩失败：${(e as Error).message}`,
        });
      }
    }
  } else {
    for (const file of files) {
      try {
        const finalPath = await createCompressedArchive(
          [file],
          path.dirname(file.path),
          file.name,
          config,
        );
        await recordSuccess(
          finalPath,
          [file],
          `压缩完成：${file.path} -> ${finalPath}`,
        );
      } catch (e) {
        logger.log({
          taskId: ctx.taskId,
          runId: ctx.runId,
          stepId: step.id,
          timestamp: Date.now(),
          level: "error",
          message: `压缩失败：${file.path}，${(e as Error).message}`,
        });
      }
    }
  }

  return {
    success: true,
    files: resultFiles,
    deferredOutputPaths:
      deferredOutputPaths.length > 0 ? deferredOutputPaths : undefined,
  };
}

async function executeDelete(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  const config = step.config.delete!;
  const remainingFiles: FileItem[] = [];

  for (const file of files) {
    try {
      if (file.isDirectory) {
        await fs.rmdir(file.path, { recursive: true });
      } else {
        await fs.unlink(file.path);
      }
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "info",
        message: `删除完成：${file.path}`,
      });
    } catch (e) {
      logger.log({
        taskId: ctx.taskId,
        runId: ctx.runId,
        stepId: step.id,
        timestamp: Date.now(),
        level: "error",
        message: `删除失败：${file.path}，${(e as Error).message}`,
      });
      remainingFiles.push(file);
    }
  }

  return { success: true, files: remainingFiles };
}

export async function executeStep(
  step: WorkflowStep,
  files: FileItem[],
  ctx: ExecutionContext,
): Promise<StepResult> {
  switch (step.type) {
    case "filter":
      return executeFilter(step, files, ctx);
    case "move":
      return executeMove(step, files, ctx);
    case "extract":
      return executeExtract(step, files, ctx);
    case "compress":
      return executeCompress(step, files, ctx);
    case "delete":
      return executeDelete(step, files, ctx);
    default:
      return {
        success: false,
        files,
        message: `未知步骤类型：${(step as WorkflowStep).type}`,
      };
  }
}
