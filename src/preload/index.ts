import { contextBridge, ipcRenderer } from "electron";
import { IpcChannels } from "../shared/types";

const api = {
  task: {
    create: (task: Parameters<IpcChannels["task:create"]>[0]) =>
      ipcRenderer.invoke("task:create", task),
    update: (task: Parameters<IpcChannels["task:update"]>[0]) =>
      ipcRenderer.invoke("task:update", task),
    delete: (taskId: string) => ipcRenderer.invoke("task:delete", taskId),
    list: () => ipcRenderer.invoke("task:list"),
    get: (taskId: string) => ipcRenderer.invoke("task:get", taskId),
    duplicate: (taskId: string) => ipcRenderer.invoke("task:duplicate", taskId),
    run: (taskId: string) => ipcRenderer.invoke("task:run", taskId),
    stop: (taskId: string) => ipcRenderer.invoke("task:stop", taskId),
    enable: (taskId: string, enabled: boolean) =>
      ipcRenderer.invoke("task:enable", taskId, enabled),
  },
  log: {
    list: (taskId: string, runId?: string) =>
      ipcRenderer.invoke("log:list", taskId, runId),
    clear: (taskId: string) => ipcRenderer.invoke("log:clear", taskId),
  },
  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    set: (settings: Parameters<IpcChannels["settings:set"]>[0]) =>
      ipcRenderer.invoke("settings:set", settings),
  },
  dialog: {
    selectFolder: () => ipcRenderer.invoke("dialog:selectFolder"),
  },
  filter: {
    preview: (payload: Parameters<IpcChannels["filter:preview"]>[0]) =>
      ipcRenderer.invoke("filter:preview", payload),
  },
  on: (channel: string, callback: (...args: unknown[]) => void) => {
    const wrapper = (_: unknown, ...args: unknown[]): void => callback(...args);
    ipcRenderer.on(channel, wrapper);
    return () => ipcRenderer.removeListener(channel, wrapper);
  },
};

contextBridge.exposeInMainWorld("electronAPI", api);

export type ElectronAPI = typeof api;
