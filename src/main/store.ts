import { promises as fs } from "fs";
import * as path from "path";
import { app } from "electron";
import { Task, AppSettings } from "../shared/types";

interface StoreData {
  tasks: Task[];
  settings: AppSettings;
}

const defaultData: StoreData = {
  tasks: [],
  settings: {
    defaultOverwriteMode: "skip",
    maxLogEntries: 5000,
    theme: "dark",
  },
};

function getStorePath(): string {
  const userData = app.getPath("userData");
  return path.join(userData, "file-archiver-config.json");
}

let cache: StoreData | null = null;

export async function loadStore(): Promise<StoreData> {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(getStorePath(), "utf-8");
    cache = { ...defaultData, ...JSON.parse(raw) };
  } catch {
    cache = { ...defaultData };
  }
  return cache;
}

export async function saveStore(data: Partial<StoreData>): Promise<void> {
  if (!cache) await loadStore();
  cache = { ...cache!, ...data };
  await fs.mkdir(path.dirname(getStorePath()), { recursive: true });
  await fs.writeFile(getStorePath(), JSON.stringify(cache, null, 2), "utf-8");
}

export function getStore(): StoreData {
  if (!cache) throw new Error("Store not loaded");
  return cache;
}
