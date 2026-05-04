# FileArchiver

一个基于 Electron + React + TypeScript 的桌面文件归档工具。  
它通过“可编排工作流”把筛选、移动、解压、压缩、删除等动作串联起来，支持单次执行、实时监控和定时执行三种运行模式。

## 核心能力

- 任务管理：创建、编辑、启用/禁用、删除归档任务；支持从已有任务**复制为新任务**（快速套用步骤与配置）。
- 多模式执行：
  - `once`：手动触发一次；
  - `watch`：监听目录变更后自动触发；
  - `schedule`：按分钟间隔周期执行。
- 工作流步骤（Pipeline）：
  - `filter`：按文件名、正则、扩展名、大小、修改时间过滤；若筛选为**第一步**，可在编辑器中对监听目录（第一层）做**筛选验证**预览；
  - `move`：移动到目标目录，支持冲突覆盖/跳过；
  - `extract`：解压 `zip/tar/tar.gz/tgz`；可选项：任务**全部成功结束后**再删除本步解压产物；
  - `compress`：压缩为 `zip/tar/7z`（单包、单包「按父目录分包」或分别压缩）；可选项：任务**全部成功结束后**再删除本步生成的压缩包；
  - `delete`：删除文件或目录。
- 实时反馈：运行进度、步骤状态、日志流式展示。
- 界面主题：侧栏可切换暗色 / 亮色，与 `settings.theme` 同步持久化。
- 本地持久化：任务和设置保存在用户目录配置文件中。

## 技术栈

- Electron + electron-vite
- React 18
- TypeScript
- chokidar（目录监听）
- unzipper（ZIP 流式解压）/ tar（流式解包）/ 7za（ZIP·7Z·TAR 打包与多格式解压）

## 项目结构

```text
src/
  main/                 # Electron 主进程（任务调度、执行引擎、IPC）
    core/
      taskManager.ts
      workflowEngine.ts
      stepEngine.ts
      fileWatcher.ts
      logger.ts
    ipc.ts
    store.ts
  preload/              # 预加载层：暴露安全的 electronAPI
  renderer/             # React 前端界面
    src/
      components/
      stores/
  shared/               # 主进程/渲染进程共享类型定义
```

## 快速开始

### 1) 安装依赖

```bash
npm install
```

### 2) 启动开发环境

```bash
npm run dev
```

### 3) 代码检查

```bash
npm run typecheck
npm run lint
```

### 4) 构建与打包

```bash
npm run build
npm run build:win
npm run build:mac
npm run build:linux
```

## 常用脚本

- `npm run dev`：启动 Electron + Renderer 开发模式
- `npm run start`：预览构建结果
- `npm run typecheck`：主进程与前端类型检查
- `npm run lint`：执行 ESLint 并自动修复可修复问题
- `npm run format`：使用 Prettier 格式化项目

## 使用流程

1. 新建任务，设置任务名称、监听目录和执行模式。  
2. 选择并排序工作流步骤（可组合多个步骤）。  
3. 保存后在任务详情页手动执行或等待自动触发。  
4. 在日志面板查看每一步执行结果和异常信息。

## 数据与配置

- 配置文件路径：`app.getPath('userData')/file-archiver-config.json`
- 默认设置：
  - `defaultOverwriteMode: skip`
  - `maxLogEntries: 5000`
  - `theme: dark`

## 注意事项

- `zip` / `7z` / `tar` 压缩均通过 **7za** 生成；解压侧 ZIP 优先 **读流 + unzipper**，失败再 **7za**；tar/tar.gz 等优先 **读流 + node-tar** 解包，降低主进程内存峰值。
- `watch`（实时监控）模式：仅监听**监听目录根路径下的直接变化**，子目录内部变更不会触发任务。
- 当前扫描逻辑默认扫描目标目录的第一层条目，不递归处理子目录内容。
- 删除步骤为直接删除，请谨慎组合自动触发模式（尤其是 `watch` 模式）。
- 建议先在测试目录验证工作流，再应用到正式数据目录。
