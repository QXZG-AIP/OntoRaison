import { useId, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronDown, Search } from 'lucide-react';
import { usePortalContainer } from '@librechat/client';

type SearchOption = { value: string; label: string; searchText?: string };

export default function SearchableSelect({
  options,
  value,
  label,
  placeholder,
  searchPlaceholder,
  noResults,
  onValueChange,
  disabled,
  required = false,
}: {
  options: SearchOption[];
  value: string;
  label: string;
  placeholder: string;
  searchPlaceholder: string;
  noResults: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  const portalContainer = usePortalContainer();
  const [open, setOpen] = useState(false);
  const valueId = useId();
  const selected = options.find((item) => item.value === value);

  return (
    <Popover.Root modal open={open && !disabled} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={disabled}
        aria-label={label}
        aria-required={required || undefined}
        aria-describedby={valueId}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border-light bg-presentation px-3 text-left font-mono text-sm text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <span id={valueId} className={selected ? 'min-w-0 truncate' : 'min-w-0 truncate text-text-tertiary'} title={selected?.label}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
      </Popover.Trigger>
      <Popover.Portal container={portalContainer}>
        <Popover.Content
          aria-label={label}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="pointer-events-auto z-[250] w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-lg border border-border-light bg-surface-primary text-text-primary shadow-lg"
        >
          <Command
            label={searchPlaceholder}
            filter={(_value, search, keywords = []) =>
              Number(keywords.some((name) => name.toLowerCase().includes(search.trim().toLowerCase())))
            }
            className="flex max-h-[min(18rem,var(--radix-popover-content-available-height))] flex-col"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-border-light px-3 focus-within:border-primary">
              <Search aria-hidden="true" className="size-4 shrink-0 text-text-tertiary" />
              <Command.Input
                placeholder={searchPlaceholder}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-text-tertiary"
              />
            </div>
            <Command.List label={label} className="min-h-0 overflow-y-auto p-1">
              <Command.Empty className="px-2 py-1.5 text-xs text-text-secondary">
                <p role="status">{noResults}</p>
              </Command.Empty>
              {options.map((item, index) => (
                <Command.Item
                  key={item.value}
                  value={String(index)}
                  keywords={[item.searchText ?? item.label]}
                  aria-current={item.value === value || undefined}
                  onSelect={() => {
                    setOpen(false);
                    if (item.value !== value) onValueChange(item.value);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm aria-selected:bg-surface-hover"
                >
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.label}</span>
                  {item.value === value && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
