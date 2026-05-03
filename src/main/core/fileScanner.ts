import { FileItem } from "../../shared/types";
import { promises as fs } from "fs";
import * as path from "path";

export async function scanFolder(folderPath: string): Promise<FileItem[]> {
  const result: FileItem[] = [];

  async function scan(dir: string): Promise<void> {
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry);
      try {
        const stat = await fs.stat(fullPath);
        result.push({
          path: fullPath,
          name: entry,
          isDirectory: stat.isDirectory(),
          size: stat.size,
          modifiedAt: stat.mtime.getTime(),
        });
      } catch {
        // ignore inaccessible files
      }
    }
  }

  await scan(folderPath);
  return result;
}

export async function scanFolderRecursive(
  folderPath: string,
): Promise<FileItem[]> {
  const result: FileItem[] = [];

  async function scan(dir: string): Promise<void> {
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry);
      try {
        const stat = await fs.stat(fullPath);
        result.push({
          path: fullPath,
          name: entry,
          isDirectory: stat.isDirectory(),
          size: stat.size,
          modifiedAt: stat.mtime.getTime(),
        });
        if (stat.isDirectory()) {
          await scan(fullPath);
        }
      } catch {
        // ignore inaccessible files
      }
    }
  }

  await scan(folderPath);
  return result;
}
