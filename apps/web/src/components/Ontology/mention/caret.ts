/** Viewport coordinates of the caret in a textarea (mirror-div technique). */
export function getTextareaCaretViewportPoint(
  textarea: HTMLTextAreaElement,
  position: number,
): { x: number; y: number; lineHeight: number } {
  const style = window.getComputedStyle(textarea);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.top = '0';
  mirror.style.left = '-9999px';
  mirror.style.boxSizing = style.boxSizing;
  mirror.style.width = `${textarea.clientWidth}px`;
  mirror.style.height = 'auto';
  mirror.style.overflow = 'hidden';
  mirror.style.borderTopWidth = style.borderTopWidth;
  mirror.style.borderRightWidth = style.borderRightWidth;
  mirror.style.borderBottomWidth = style.borderBottomWidth;
  mirror.style.borderLeftWidth = style.borderLeftWidth;
  mirror.style.borderStyle = style.borderStyle;
  mirror.style.paddingTop = style.paddingTop;
  mirror.style.paddingRight = style.paddingRight;
  mirror.style.paddingBottom = style.paddingBottom;
  mirror.style.paddingLeft = style.paddingLeft;
  mirror.style.font = style.font;
  mirror.style.fontSize = style.fontSize;
  mirror.style.fontFamily = style.fontFamily;
  mirror.style.fontWeight = style.fontWeight;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.lineHeight = style.lineHeight;
  mirror.style.textAlign = style.textAlign;
  mirror.style.textTransform = style.textTransform;
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflowWrap = 'break-word';

  const value = textarea.value;
  const safePosition = Math.max(0, Math.min(position, value.length));
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.textContent = value.slice(0, safePosition);
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  const textareaRect = textarea.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  const mirrorRect = mirror.getBoundingClientRect();
  const parsedLineHeight = Number.parseFloat(style.lineHeight);
  const fontSize = Number.parseFloat(style.fontSize) || 16;
  const lineHeight =
    Number.isFinite(parsedLineHeight) && parsedLineHeight > 0 ? parsedLineHeight : fontSize * 1.2;

  const x = textareaRect.left - textarea.scrollLeft + (markerRect.left - mirrorRect.left);
  const y = textareaRect.top - textarea.scrollTop + (markerRect.top - mirrorRect.top);

  mirror.remove();

  return {
    x: Number.isFinite(x) ? x : textareaRect.left,
    y: Number.isFinite(y) ? y : textareaRect.top,
    lineHeight,
  };
}
