import { useEffect, useMemo, useRef, useState } from "react";
import { LogEntry } from "../../../shared/types";

interface Props {
  taskId: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  store: {
    logs: LogEntry[];
    refreshLogs: (taskId: string) => Promise<void>;
    clearLogs: (taskId: string) => Promise<void>;
  };
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getLevelLabel(level: LogEntry["level"]): string {
  switch (level) {
    case "info":
      return "信息";
    case "warn":
      return "警告";
    case "error":
      return "错误";
    default:
      return level;
  }
}

function hasFilterDetail(log: LogEntry): boolean {
  return log.detail?.kind === "filter-result";
}

export default function LogViewer({
  taskId,
  store,
  collapsed,
  onToggleCollapse,
}: Props): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const [collapsedRuns, setCollapsedRuns] = useState<Set<string>>(new Set());
  const [expandedLogDetails, setExpandedLogDetails] = useState<Set<string>>(
    new Set(),
  );

  useEffect(() => {
    store.refreshLogs(taskId);
  }, [taskId]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [store.logs]);

  const filteredLogs = store.logs.filter((l) => l.taskId === taskId);
  const groupedRuns = useMemo(() => {
    const runMap = new Map<string, LogEntry[]>();
    for (const log of filteredLogs) {
      const logs = runMap.get(log.runId) || [];
      logs.push(log);
      runMap.set(log.runId, logs);
    }

    return Array.from(runMap.entries())
      .map(([runId, logs]) => {
        const sortedLogs = [...logs].sort((a, b) => a.timestamp - b.timestamp);
        return {
          runId,
          logs: sortedLogs,
          startedAt: sortedLogs[0]?.timestamp || 0,
        };
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  }, [filteredLogs]);

  const toggleRun = (runId: string): void => {
    setCollapsedRuns((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) {
        next.delete(runId);
      } else {
        next.add(runId);
      }
      return next;
    });
  };

  const toggleLogDetail = (logId: string): void => {
    setExpandedLogDetails((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) {
        next.delete(logId);
      } else {
        next.add(logId);
      }
      return next;
    });
  };

  return (
    <div className={`log-viewer ${collapsed ? "collapsed" : ""}`}>
      <div className="log-header">
        <h3>运行日志</h3>
        <div className="log-header-actions">
          <span className="log-count">{filteredLogs.length} 条记录</span>
          <button
            className="btn-icon"
            onClick={() => store.refreshLogs(taskId)}
            title="刷新"
          >
            ⟳
          </button>
          <button
            className="btn-icon"
            onClick={() => store.clearLogs(taskId)}
            title="清空"
            disabled={collapsed}
          >
            🗑
          </button>
          <button
            className="btn-icon"
            onClick={() =>
              setCollapsedRuns(new Set(groupedRuns.map((run) => run.runId)))
            }
            title="按运行全部折叠"
            disabled={collapsed}
          >
            －
          </button>
          <button
            className="btn-icon"
            onClick={() => setCollapsedRuns(new Set())}
            title="按运行全部展开"
            disabled={collapsed}
          >
            ＋
          </button>
          <button
            className="btn-icon"
            onClick={onToggleCollapse}
            title={collapsed ? "展开日志面板" : "折叠日志面板"}
          >
            {collapsed ? "▸" : "▾"}
          </button>
        </div>
      </div>
      {!collapsed && (
        <div className="log-list" ref={listRef}>
          {filteredLogs.length === 0 && (
            <div className="log-empty">暂无日志</div>
          )}
          {groupedRuns.map((run, index) => {
            const isCollapsedRun = collapsedRuns.has(run.runId);
            return (
              <div key={run.runId} className="log-run-group">
                <div className="log-run-header">
                  <div className="log-run-meta">
                    运行 #{index + 1} · {run.logs.length} 条 · 开始于{" "}
                    {formatDateTime(run.startedAt)}
                  </div>
                  <button
                    className="btn-icon"
                    onClick={() => toggleRun(run.runId)}
                    title={isCollapsedRun ? "展开该运行日志" : "折叠该运行日志"}
                  >
                    {isCollapsedRun ? "▸" : "▾"}
                  </button>
                </div>
                {!isCollapsedRun &&
                  run.logs.map((log) => {
                    const expandable = hasFilterDetail(log);
                    const detailOpen = expandedLogDetails.has(log.id);
                    return (
                      <div
                        key={log.id}
                        className={`log-entry ${expandable ? "log-entry--expandable" : ""}`}
                      >
                        <div className="log-entry-row">
                          <span className="log-time">
                            {formatTime(log.timestamp)}
                          </span>
                          <span className={`log-level ${log.level}`}>
                            {getLevelLabel(log.level)}
                          </span>
                          {expandable ? (
                            <button
                              type="button"
                              className="log-message log-message--toggle"
                              onClick={() => toggleLogDetail(log.id)}
                              aria-expanded={detailOpen}
                              title="点击查看完整列表（高亮为通过筛选）"
                            >
                              <span className="log-message-text">
                                {log.message}
                              </span>
                              <span className="log-message-chevron" aria-hidden>
                                {detailOpen ? "▾" : "▸"}
                              </span>
                            </button>
                          ) : (
                            <span className="log-message">{log.message}</span>
                          )}
                        </div>
                        {expandable &&
                          detailOpen &&
                          log.detail?.kind === "filter-result" && (
                            <div className="log-entry-detail log-filter-matched">
                              {log.detail.items.length === 0 ? (
                                <div className="log-filter-matched-empty">
                                  无待筛选文件
                                </div>
                              ) : (
                                <>
                                  <div
                                    className="log-filter-legend"
                                    aria-hidden
                                  >
                                    <span className="log-filter-legend-sample log-filter-legend-sample--hit">
                                      通过筛选
                                    </span>
                                    <span className="log-filter-legend-sample log-filter-legend-sample--miss">
                                      未通过
                                    </span>
                                  </div>
                                  <ul className="log-filter-matched-list">
                                    {log.detail.items.map((item) => (
                                      <li
                                        key={item.path}
                                        className={`log-filter-matched-item ${item.matched ? "log-filter-matched-item--hit" : "log-filter-matched-item--miss"}`}
                                      >
                                        <span className="log-filter-matched-kind">
                                          {item.isDirectory ? "目录" : "文件"}
                                        </span>
                                        <span className="log-filter-matched-name">
                                          {item.name}
                                        </span>
                                        <span className="log-filter-matched-path">
                                          {item.path}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </>
                              )}
                            </div>
                          )}
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
