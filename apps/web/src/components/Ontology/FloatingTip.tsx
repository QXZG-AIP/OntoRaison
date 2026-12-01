import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '~/utils';

type TipSide = 'bottom' | 'top' | 'right';

/** 由锚点矩形推出浮窗的固定定位坐标。 */
function tipPosition(rect: DOMRect, side: TipSide): CSSProperties {
  if (side === 'right') {
    return {
      left: rect.right + 8,
      top: rect.top + rect.height / 2,
      transform: 'translateY(-50%)',
    };
  }
  if (side === 'top') {
    return { left: rect.left, top: rect.top - 6, transform: 'translateY(-100%)' };
  }
  return { left: rect.left, top: rect.bottom + 6 };
}

/**
 * 悬停或键盘聚焦时，在元素旁弹出一个浮窗。
 * 用 portal + `position: fixed` 定位，避免被侧栏等 overflow 容器裁剪。
 */
export function FloatingTip({
  label,
  description,
  side = 'bottom',
  className,
  children,
}: {
  label: string;
  description?: string;
  side?: TipSide;
  className?: string;
  children: ReactNode;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  /** 滚动 / 缩放时自增一下就够：位置在渲染时按锚点实时算，不必另存一份。 */
  const [, reposition] = useState(0);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const update = () => reposition((count) => count + 1);
    // 捕获阶段监听，侧栏等内部滚动容器滚动时也能跟着重定位。
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  const style =
    open && anchorRef.current ? tipPosition(anchorRef.current.getBoundingClientRect(), side) : undefined;

  return (
    <>
      <span
        ref={anchorRef}
        className={cn('inline-flex', className)}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {children}
      </span>
      {open &&
        style &&
        createPortal(
          <span
            id={tooltipId}
            role="tooltip"
            className="pointer-events-none fixed z-[9999] flex flex-col gap-0.5 rounded-md border border-border-light bg-surface-primary px-2.5 py-1.5 text-xs text-text-primary shadow-md"
            style={style}
          >
            <span className="whitespace-nowrap font-medium">{label}</span>
            {description ? (
              <span className="whitespace-nowrap text-[11px] text-text-tertiary">{description}</span>
            ) : null}
          </span>,
          document.body,
        )}
    </>
  );
}
