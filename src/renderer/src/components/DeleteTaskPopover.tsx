import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

/** 与 `BrowserWindow` 的 `titleBarStyle: 'hiddenInset'` 预留区对齐，避免弹层顶入系统标题栏可视层之下 */
const SAFE_TOP = 44;
const SAFE_BOTTOM = 12;
const SAFE_H = 12;

interface Props {
  open: boolean;
  taskName: string;
  anchorRef: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export default function DeleteTaskPopover({
  open,
  taskName,
  anchorRef,
  onCancel,
  onConfirm,
}: Props): JSX.Element | null {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  const [placement, setPlacement] = useState<"left" | "right">("left");
  const [positionReady, setPositionReady] = useState(false);

  useLayoutEffect(() => {
    if (!open) {
      setPositionReady(false);
      return;
    }
    const el = anchorRef.current;
    if (!el) return;

    setPositionReady(false);

    let cancelled = false;
    let settleFrames = 0;
    const MAX_SETTLE = 16;
    let pendingRaf = 0;
    /** 列表插入/动画后再显示，减少定位从「左」翻到「右」的可见跳动 */
    let stabilizeFramesLeft = 3;

    const update = (): void => {
      if (cancelled) return;
      const r = el.getBoundingClientRect();
      const gap = 10;
      let top = r.top + r.height / 2;
      let left = r.left - gap;
      let transform: CSSProperties["transform"] = "translate(-100%, -50%)";
      let nextPlacement: "left" | "right" = "left";

      const pop = popoverRef.current;
      if (!pop) {
        if (settleFrames++ < MAX_SETTLE) {
          pendingRaf = requestAnimationFrame(update);
        }
        return;
      }

      const pr = pop.getBoundingClientRect();
      /** 宽或高为 0 时无法判断左侧是否够放，若强行选「左」会在下一帧宽度出现后改「右」导致跳动 */
      if (pr.height < 1 || pr.width < 1) {
        if (settleFrames++ < MAX_SETTLE) {
          pendingRaf = requestAnimationFrame(update);
        }
        return;
      }

      settleFrames = 0;

      const half = pr.height / 2;
      const popTop = top - half;
      const popBottom = top + half;
      const maxBottom = window.innerHeight - SAFE_BOTTOM;
      if (popTop < SAFE_TOP) {
        top = SAFE_TOP + half;
      } else if (popBottom > maxBottom) {
        top = maxBottom - half;
      }

      const popW = pr.width;
      const leftEdgeWhenBesideLeft = r.left - gap - popW;
      if (leftEdgeWhenBesideLeft >= SAFE_H) {
        left = r.left - gap;
        transform = "translate(-100%, -50%)";
        nextPlacement = "left";
      } else {
        left = r.right + gap;
        transform = "translate(0, -50%)";
        nextPlacement = "right";
        const rightEdge = left + popW;
        if (rightEdge > window.innerWidth - SAFE_H) {
          left = Math.max(SAFE_H, window.innerWidth - SAFE_H - popW);
        }
      }

      setPlacement(nextPlacement);
      setStyle({
        position: "fixed",
        left,
        top,
        transform,
        zIndex: 100000,
      });

      if (stabilizeFramesLeft > 0) {
        stabilizeFramesLeft--;
        pendingRaf = requestAnimationFrame(update);
      } else {
        setPositionReady(true);
      }
    };

    update();

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (!cancelled) update();
          })
        : null;
    ro?.observe(el);

    window.addEventListener("resize", update);
    return () => {
      cancelled = true;
      cancelAnimationFrame(pendingRaf);
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [open, anchorRef, taskName]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent): void => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t)) return;
      if (anchorRef.current?.contains(t)) return;
      onCancel();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onCancel, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onScroll = (): void => onCancel();
    const panel = document.querySelector(".task-detail");
    const list = document.querySelector(".task-list");
    panel?.addEventListener("scroll", onScroll, { passive: true });
    list?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      panel?.removeEventListener("scroll", onScroll);
      list?.removeEventListener("scroll", onScroll);
    };
  }, [open, onCancel]);

  if (!open) return null;

  const displayName = taskName.trim() || "未命名任务";

  const mergedStyle: CSSProperties = {
    ...style,
    opacity: positionReady ? 1 : 0,
    visibility: positionReady ? "visible" : "hidden",
    pointerEvents: positionReady ? "auto" : "none",
  };

  return createPortal(
    <div
      ref={popoverRef}
      className="delete-task-popover"
      style={mergedStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-task-popover-title"
      data-placement={placement}
    >
      <div
        className={`delete-task-popover-inner ${placement === "right" ? "delete-task-popover-inner--anchor-right" : ""}`}
      >
        <div className="delete-task-popover-card">
          <div
            id="delete-task-popover-title"
            className="delete-task-popover-title"
          >
            删除任务
          </div>
          <p className="delete-task-popover-desc">
            将永久删除「
            <span className="delete-task-popover-name">{displayName}</span>
            」，无法恢复。
          </p>
          <div className="delete-task-popover-actions">
            <button
              type="button"
              className="btn-secondary delete-task-popover-btn"
              onClick={onCancel}
            >
              取消
            </button>
            <button
              type="button"
              className="btn-delete-confirm"
              onClick={() => void onConfirm()}
            >
              删除
            </button>
          </div>
        </div>
        <div
          className={`delete-task-popover-arrow ${placement === "right" ? "delete-task-popover-arrow--leading" : ""}`}
          aria-hidden
        />
      </div>
    </div>,
    document.body,
  );
}
