# AGENTS 指南（FileArchiver）

本文件用于指导在本仓库中协作的 AI Agent / 开发者，帮助快速理解架构并保持改动一致性。

## 目标与边界

- 目标：稳定迭代“文件归档工作流”能力，优先保证任务执行正确性与数据安全。
- 边界：本项目是本地桌面应用，不引入远程服务依赖，不将本地文件内容上传网络。

## 架构速览

- `src/main`：主进程
  - `ipc.ts`：IPC 入口与事件转发
  - `store.ts`：任务与设置持久化
  - `core/taskManager.ts`：任务生命周期与调度
  - `core/workflowEngine.ts`：工作流执行编排（任务成功结束后批量删除解压/压缩步骤登记的产出路径）
  - `core/stepEngine.ts`：步骤实现（filter/move/extract/compress/delete）
  - `core/taskOutputCleanup.ts`：任务成功后延迟删除产出路径（与步骤内「删除源」区分）
  - `core/filterApply.ts`：筛选条件匹配与 `filter:preview`（与运行时第一层扫描一致）
  - `core/fileWatcher.ts`：目录监听与防抖触发（`watch` 仅监听根目录，不递归子目录）
- `src/preload`：通过 `contextBridge` 暴露 `window.electronAPI`
- `src/renderer`：React UI（任务编辑、详情、日志、列表）
- `src/shared/types.ts`：跨进程共享类型与 IPC 通道类型

## 修改优先级约定

当需求涉及“新增/修改能力”时，按以下顺序改动，避免前后不一致：

1. 先改 `src/shared/types.ts`（类型和通道定义）；
2. 再改 `src/main/ipc.ts`（主进程实现）；
3. 同步 `src/preload/index.ts`（渲染层可调用 API）；
4. 最后改 `src/renderer`（状态管理和 UI）。

## 工作流与任务约定

- 任务模式：
  - `once`：手动触发
  - `watch`：监听文件夹变动触发
  - `schedule`：按分钟间隔触发
- 任务可复制：`task:duplicate` 基于已有任务生成新任务（新 id、步骤/条件 id 重建，默认禁用）。
- 步骤类型：`filter` / `move` / `extract` / `compress` / `delete`
- 解压/压缩步骤可选 `deleteOutputsOnTaskSuccess`：仅当**整次任务运行成功完成**后删除该步产出（路径收集于 `StepResult.deferredOutputPaths`）。
- 任务状态以 `TaskManager` 与 `WorkflowEngine` 事件为准，渲染层只做展示和调用。

## 安全与风险控制

- 任何涉及 `delete`、`move`、覆盖写入的改动，必须优先考虑误操作保护。
- 默认应保守处理冲突（优先 `skip`），除非需求明确要求覆盖。
- 自动触发逻辑（`watch`/`schedule`）改动要重点评估“重复触发”和“并发执行”风险。

## 代码风格与工程规范

- 使用 TypeScript 严格类型，不绕过共享类型定义。
- 新增 IPC 必须在 `src/shared/types.ts` 中补充类型签名。
- 保持主进程与渲染进程职责清晰：文件系统操作仅在主进程执行。
- 仅在必要处增加注释，注释解释“原因”，避免解释显而易见的“动作”。

## 本地验证清单

提交前至少执行：

```bash
npm run typecheck
npm run lint
```

如涉及打包或 Electron 行为变更，额外执行：

```bash
npm run build
```

## 文档维护

- 功能变更后同步更新 `README.md` 的“核心能力”“使用流程”“注意事项”。
- 如新增步骤类型或任务模式，必须同步更新本文件对应章节。
