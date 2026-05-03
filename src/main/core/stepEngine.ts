import {
  FileItem,
  StepResult,
  WorkflowStep,
  OverwriteMode,
  ExecutionContext,
} from "../../shared/types";
import { applyFilterConfig } from "./filterApply";
import { promises as fs, createReadStream } from "fs";
import * as path from "path";
import { spawn } from "child_process";
import AdmZip from "adm-zip";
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

  logger.log({
    taskId: ctx.taskId,
    runId: ctx.runId,
    stepId: step.id,
    timestamp: Date.now(),
    level: "info",
    message: `筛选结果：${files.length} -> ${filtered.length}（${operatorLabel}，共 ${config.conditions.length} 条条件）`,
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

async function extractZip(
  filePath: string,
  destDir: string,
  password?: string,
): Promise<void> {
  const zip = new AdmZip(filePath);
  zip.extractAllTo(destDir, true, false, password || "");
}

async function extractTar(filePath: string, destDir: string): Promise<void> {
  await tar.extract({ file: filePath, cwd: destDir });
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

async function extractZipStream(
  filePath: string,
  destDir: string,
  password?: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath).pipe(
      unzipper.Extract({ path: destDir, ...(password ? { password } : {}) }),
    );
    stream.on("close", resolve);
    stream.on("error", reject);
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
          await extractZip(filePath, destDir, pwd);
        } catch {
          await extractZipStream(filePath, destDir, pwd);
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

/** 从列表中移除已解压的压缩包，追加解压目录下相对解压前新增的文件/文件夹项。 */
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
      resultFiles.push(...newItems);

      if (config.deleteOutputsOnTaskSuccess) {
        for (const item of newItems) {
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
        }）：${file.path} -> ${destDir}，新增 ${newItems.length} 项`,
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

  if (config.mode === "single") {
    const outputDir = path.dirname(files[0]?.path || ".");
    const outputName = config.outputName || `archive-${Date.now()}`;
    const outputPath = path.join(outputDir, `${outputName}.${config.format}`);
    const finalPath =
      (await safeDest(
        outputPath,
        config.password ? "overwrite" : "overwrite",
      )) || outputPath;

    try {
      if (config.format === "zip") {
        const zip = new AdmZip();
        for (const file of files) {
          if (file.isDirectory) {
            zip.addLocalFolder(file.path, file.name);
          } else {
            zip.addLocalFile(file.path, "", file.name);
          }
        }
        zip.writeZip(finalPath);
      } else if (config.format === "7z") {
        const { cwd, entries } = buildArchiveEntries(files);
        if (entries.length === 0) {
          throw new Error("没有可压缩的文件");
        }
        const args = ["a", "-t7z", "-y", finalPath, ...entries];
        if (config.password) {
          args.push(`-p${config.password}`);
        }
        await run7zCommand(args, cwd);
      } else {
        const tarEntries = files.map((f) => f.path);
        await tar.create(
          { file: finalPath, cwd: path.dirname(tarEntries[0]) },
          tarEntries.map((p) => path.relative(path.dirname(tarEntries[0]), p)),
        );
      }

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
        message: `已压缩为单个文件：${finalPath}`,
      });

      if (config.deleteSource) {
        for (const src of files) {
          await removeSourcePathQuiet(
            src.path,
            src.isDirectory,
            ctx,
            step.id,
            `压缩后已删除源：${src.path}`,
          );
        }
      }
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
  } else {
    for (const file of files) {
      const outputDir = path.dirname(file.path);
      const outputName = file.name;
      const outputPath = path.join(outputDir, `${outputName}.${config.format}`);
      const finalPath = (await safeDest(outputPath, "overwrite")) || outputPath;

      try {
        if (config.format === "zip") {
          const zip = new AdmZip();
          if (file.isDirectory) {
            zip.addLocalFolder(file.path);
          } else {
            zip.addLocalFile(file.path);
          }
          zip.writeZip(finalPath);
        } else if (config.format === "7z") {
          const args = ["a", "-t7z", "-y", finalPath, file.name];
          if (config.password) {
            args.push(`-p${config.password}`);
          }
          await run7zCommand(args, outputDir);
        } else {
          await tar.create({ file: finalPath, cwd: outputDir }, [file.name]);
        }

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
          message: `压缩完成：${file.path} -> ${finalPath}`,
        });

        if (config.deleteSource) {
          await removeSourcePathQuiet(
            file.path,
            file.isDirectory,
            ctx,
            step.id,
            `压缩后已删除源：${file.path}`,
          );
        }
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
