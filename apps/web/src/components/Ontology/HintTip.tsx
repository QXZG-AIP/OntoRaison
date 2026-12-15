import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

/**
 * 悬浮说明浮窗。默认渲染为标签旁的问号提示；传入 children 时可包裹任意触发元素
 * （如核验状态图标 / 按钮），鼠标悬停时在光标处显示说明。用 portal 渲染，避免被滚动区裁剪。
 */
export function HintTip({
  text,
  children,
  className = '',
}: {
  text: string;
  children?: ReactNode;
  className?: string;
}) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const above = anchor ? anchor.y > 140 : true;
  return (
    <>
      <span
        className={
          children
            ? `inline-flex ${className}`
            : `inline-flex cursor-help text-text-tertiary ${className}`
        }
        onMouseEnter={(event) => setAnchor({ x: event.clientX, y: event.clientY })}
        onMouseMove={(event) => setAnchor({ x: event.clientX, y: event.clientY })}
        onMouseLeave={() => setAnchor(null)}
      >
        {children ?? <CircleHelp className="size-3.5" aria-hidden="true" />}
      </span>
      {anchor &&
        createPortal(
          <span
            className="pointer-events-none fixed z-[9999] w-max max-w-64 rounded-md bg-black/90 px-2.5 py-1.5 text-[11px] font-normal leading-4 text-white shadow-lg"
            style={{
              left: anchor.x,
              top: above ? anchor.y - 10 : anchor.y + 16,
              transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            }}
          >
            {text}
          </span>,
          document.body,
        )}
    </>
  );
}
