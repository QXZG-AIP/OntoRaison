import { usePendingForm } from './pendingForms';
import { useId, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { HintTip } from './HintTip';
import { normalizeAliases } from './model';
import { useLocalize } from '~/hooks';

interface AliasInputProps {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  hint?: string;
  placeholder?: string;
  /** Test id for the tag container; keep aliases and labels distinguishable. */
  testId?: string;
}

/** Separators accepted when typing or pasting several aliases at once. */
const SEPARATOR = /[,，;；\n]/;

/**
 * Tag input for AOL term aliases: Enter / comma commits the draft, Backspace on
 * an empty draft removes the last tag, and duplicates or blanks are dropped.
 * When disabled it degrades to a read-only tag list.
 */
export default function AliasInput({
  label,
  value,
  onChange,
  disabled = false,
  hint,
  placeholder,
  testId = 'alias-input',
}: AliasInputProps) {
  const localize = useLocalize();
  const inputId = useId();
  const [draft, setDraft] = useState('');

  usePendingForm(Boolean(!disabled && draft.trim() && !value.includes(draft.trim())), 'onBlur');

  const commit = (raw: string) => {
    const additions = raw.split(SEPARATOR);
    const next = normalizeAliases([...value, ...additions]);
    if (next.length !== value.length) {
      onChange(next);
    }
    setDraft('');
  };

  const remove = (alias: string) => onChange(value.filter((item) => item !== alias));

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Ignore Enter while an IME composition is still choosing candidates.
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      if (draft.trim()) {
        commit(draft);
      }
      return;
    }
    if (event.key === 'Backspace' && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text');
    if (SEPARATOR.test(text)) {
      event.preventDefault();
      commit(`${draft}${text}`);
    }
  };

  return (
    <div className="block space-y-1.5 text-xs font-medium text-text-secondary">
      <label htmlFor={inputId} className="flex items-center gap-1">
        {label}
        {hint && <HintTip text={hint} />}
      </label>
      <div
        data-testid={testId}
        className="flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-lg border border-border-light bg-presentation px-2 py-1.5 text-sm text-text-primary focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
      >
        {value.map((alias) => (
          <span
            key={alias}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface-secondary py-0.5 pl-2 pr-1 text-xs font-normal text-text-primary"
          >
            <span className="truncate">{alias}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => remove(alias)}
                aria-label={`${localize('com_ui_ontology_alias_remove')} ${alias}`}
                className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-text-tertiary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
        {!disabled ? (
          <input
            id={inputId}
            value={draft}
            placeholder={value.length === 0 ? placeholder : undefined}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => draft.trim() && commit(draft)}
            className="min-w-[6rem] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-text-tertiary"
          />
        ) : (
          value.length === 0 && (
            <span id={inputId} className="px-1 text-xs font-normal text-text-tertiary">
              —
            </span>
          )
        )}
      </div>
    </div>
  );
}
