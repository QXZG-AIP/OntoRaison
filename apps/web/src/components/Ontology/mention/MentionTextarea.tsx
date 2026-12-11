import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { usePortalContainer } from '@librechat/client';
import type { OntologyModel } from '../model';
import { CONFIRMATION_PENDING_COLOR, type TConfirmationSlot } from '../confirmations';
import { HintTip } from '../HintTip';
import { useLocalize } from '~/hooks';
import { getTextareaCaretViewportPoint } from './caret';
import {
  applyMentionReplacement,
  buildMentionCatalog,
  filterMentions,
  findActiveMention,
  resolveMentionLocale,
  type MentionExclude,
  type MentionItem,
  type MentionKind,
} from './catalog';

const TEXTAREA_CLASS =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60';

const KIND_KEY: Record<MentionKind, string> = {
  property: 'com_ui_ontology_mention_kind_property',
  metric: 'com_ui_ontology_mention_kind_metric',
  function: 'com_ui_ontology_mention_kind_function',
};

type PanelStyle = {
  left: number;
  top: number;
  maxHeight: number;
  width: number;
};

function readCaret(element: HTMLTextAreaElement, fallback: number): number {
  try {
    const start = element.selectionStart;
    if (typeof start === 'number' && start >= 0) {
      return start;
    }
  } catch {
    // jsdom may throw if selection is unavailable.
  }
  return fallback;
}

export function MentionTextarea({
  label,
  value,
  onChange,
  model,
  exclude,
  hint,
  rows = 5,
  large = false,
  disabled = false,
  placeholder,
  className = '',
  confirmationSlot,
  highlightField,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  model: OntologyModel;
  exclude?: MentionExclude;
  hint?: string;
  rows?: number;
  large?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** 贴在标签旁的核验控件（口径确认状态 + 手动切换）。 */
  confirmationSlot?: ReactNode;
  /** 进度圈点击定位时高亮的字段（供滚动定位与视觉提示）。 */
  highlightField?: TConfirmationSlot;
}) {
  const localize = useLocalize();
  const portalContainer = usePortalContainer();
  const listboxId = useId();
  const fieldId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [panelStyle, setPanelStyle] = useState<PanelStyle | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  const locale = useMemo(
    () => resolveMentionLocale(typeof navigator !== 'undefined' ? navigator.language : 'en'),
    [],
  );
  const catalog = useMemo(
    () => buildMentionCatalog(model, { exclude, locale }),
    [model, exclude, locale],
  );
  const filtered = useMemo(() => filterMentions(catalog, query), [catalog, query]);

  const syncMentionFromElement = (element: HTMLTextAreaElement, nextValue = element.value) => {
    const nextCaret = readCaret(element, nextValue.length);
    setCaret(nextCaret);
    const active = findActiveMention(nextValue, nextCaret);
    if (!active || disabled) {
      setOpen(false);
      setQuery('');
      return;
    }
    setQuery(active.query);
    setOpen(true);
    setHighlight(0);
  };

  const applyItem = (item: MentionItem) => {
    const element = textareaRef.current;
    const currentValue = element?.value ?? value;
    const currentCaret = element ? readCaret(element, caret) : caret;
    const replaced = applyMentionReplacement(currentValue, currentCaret, item.insertText);
    if (!replaced) {
      return;
    }
    onChange(replaced.text);
    pendingCaretRef.current = replaced.caret;
    setOpen(false);
    setQuery('');
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target || pendingCaretRef.current == null) {
        return;
      }
      const nextCaret = pendingCaretRef.current;
      pendingCaretRef.current = null;
      target.focus();
      target.setSelectionRange(nextCaret, nextCaret);
      setCaret(nextCaret);
    });
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    if (highlight >= filtered.length) {
      setHighlight(0);
    }
  }, [filtered.length, highlight, open]);

  useLayoutEffect(() => {
    if (!open || !textareaRef.current) {
      setPanelStyle(null);
      return;
    }
    const textarea = textareaRef.current;
    const padding = 8;
    const width = Math.min(320, Math.max(220, textarea.getBoundingClientRect().width));
    let point: { x: number; y: number; lineHeight: number };
    try {
      point = getTextareaCaretViewportPoint(textarea, caret);
    } catch {
      const rect = textarea.getBoundingClientRect();
      point = { x: rect.left, y: rect.bottom, lineHeight: 20 };
    }
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const preferredMax = Math.min(18 * 16, viewportHeight - padding * 2);
    const spaceBelow = viewportHeight - (point.y + point.lineHeight) - padding;
    const spaceAbove = point.y - padding;
    const placeBelow = spaceBelow >= 120 || spaceBelow >= spaceAbove;
    const maxHeight = Math.max(96, Math.min(preferredMax, placeBelow ? spaceBelow : spaceAbove));
    let left = point.x;
    left = Math.min(Math.max(padding, left), viewportWidth - width - padding);
    const top = placeBelow
      ? Math.min(point.y + point.lineHeight + 4, viewportHeight - maxHeight - padding)
      : Math.max(padding, point.y - maxHeight - 4);
    setPanelStyle({ left, top, maxHeight, width });
  }, [open, caret, query, filtered.length, value]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onScrollOrResize = () => {
      setCaret((current) => current);
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open]);

  const kindLabel = (kind: MentionKind) => localize(KIND_KEY[kind]);

  return (
    <div
      className={`block space-y-1.5 text-xs font-medium text-text-secondary ${large ? 'flex min-h-0 flex-1 flex-col' : ''}`}
      data-confirmation-highlight={highlightField}
      style={
        highlightField
          ? {
              outline: `2px solid ${CONFIRMATION_PENDING_COLOR}`,
              outlineOffset: '2px',
              borderRadius: '0.5rem',
            }
          : undefined
      }
    >
      <div className="flex items-center gap-1">
        <label htmlFor={fieldId}>{label}</label>
        {hint && <HintTip text={hint} />}
        {confirmationSlot}
      </div>
      <textarea
        ref={textareaRef}
        id={fieldId}
        value={value}
        rows={rows}
        placeholder={placeholder ?? label}
        disabled={disabled}
        aria-label={label}
        aria-expanded={open || undefined}
        aria-controls={open ? listboxId : undefined}
        aria-autocomplete="list"
        onChange={(event) => {
          const next = event.target.value;
          onChange(next);
          const reported = event.target.selectionStart;
          // jsdom often omits selectionStart on change; assume caret at end (typing).
          const nextCaret = typeof reported === 'number' && reported >= 0 ? reported : next.length;
          setCaret(nextCaret);
          const active = findActiveMention(next, nextCaret);
          if (!active || disabled) {
            setOpen(false);
            setQuery('');
            return;
          }
          setQuery(active.query);
          setOpen(true);
          setHighlight(0);
        }}
        onClick={(event) => syncMentionFromElement(event.currentTarget)}
        onKeyUp={(event) => {
          if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            return;
          }
          syncMentionFromElement(event.currentTarget);
        }}
        onSelect={(event) => syncMentionFromElement(event.currentTarget)}
        onBlur={(event) => {
          const next = event.relatedTarget as Node | null;
          if (next && panelRef.current?.contains(next)) {
            return;
          }
          setOpen(false);
        }}
        onKeyDown={(event) => {
          if (!open) {
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setOpen(false);
            return;
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setHighlight((current) => (filtered.length === 0 ? 0 : (current + 1) % filtered.length));
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlight((current) =>
              filtered.length === 0 ? 0 : (current - 1 + filtered.length) % filtered.length,
            );
            return;
          }
          if (event.key === 'Enter' && filtered[highlight]) {
            event.preventDefault();
            applyItem(filtered[highlight]);
          }
        }}
        className={`${TEXTAREA_CLASS} resize-y py-2 leading-5 ${large ? 'min-h-72 flex-1' : ''} ${className}`}
      />
      {open &&
        panelStyle &&
        createPortal(
          <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            aria-label={label}
            className="pointer-events-auto z-[250] overflow-hidden rounded-lg border border-border-light bg-surface-primary text-text-primary shadow-lg"
            style={{
              position: 'fixed',
              left: panelStyle.left,
              top: panelStyle.top,
              width: panelStyle.width,
              maxHeight: panelStyle.maxHeight,
            }}
            onMouseDown={(event) => {
              // Keep textarea focus while clicking options.
              event.preventDefault();
            }}
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-border-light px-3">
              <Search aria-hidden="true" className="size-4 shrink-0 text-text-tertiary" />
              <span className="h-9 min-w-0 flex-1 truncate text-sm leading-9 text-text-tertiary">
                {localize('com_ui_ontology_mention_search_placeholder')}
                {query ? ` · ${query}` : ''}
              </span>
            </div>
            <ul className="min-h-0 overflow-y-auto p-1" style={{ maxHeight: panelStyle.maxHeight - 40 }}>
              {filtered.length === 0 ? (
                <li className="px-2 py-1.5 text-xs text-text-secondary" role="status">
                  {localize('com_ui_ontology_mention_empty')}
                </li>
              ) : (
                filtered.map((item, index) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={index === highlight}
                      className={`flex w-full cursor-pointer flex-col rounded-md px-2 py-1.5 text-left text-sm ${
                        index === highlight ? 'bg-surface-hover' : ''
                      }`}
                      onMouseEnter={() => setHighlight(index)}
                      onClick={() => applyItem(item)}
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere] text-text-primary">{item.label}</span>
                      <span className="text-[11px] text-text-tertiary">{kindLabel(item.kind)}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>,
          portalContainer ?? document.body,
        )}
    </div>
  );
}
