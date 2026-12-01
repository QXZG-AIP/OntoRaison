import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

/** 标签旁的问号提示：鼠标悬停时显示说明浮窗；用 portal 渲染，避免被对话框滚动区裁剪。 */
export function HintTip({ text }: { text: string }) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const above = anchor ? anchor.y > 140 : true;
  return (
    <>
      <span
        className="inline-flex cursor-help text-text-tertiary"
        onMouseEnter={(event) => setAnchor({ x: event.clientX, y: event.clientY })}
        onMouseMove={(event) => setAnchor({ x: event.clientX, y: event.clientY })}
        onMouseLeave={() => setAnchor(null)}
      >
        <CircleHelp className="size-3.5" aria-hidden="true" />
      </span>
      {anchor &&
        createPortal(
          <span
            className="pointer-events-none fixed z-[9999] max-w-64 rounded-md bg-black/90 px-2.5 py-1.5 text-[11px] font-normal leading-4 text-white shadow-lg"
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
