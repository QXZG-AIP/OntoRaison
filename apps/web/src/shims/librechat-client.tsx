import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import { useLocalize } from '~/hooks/useLocalize';
import { cn } from '~/utils';

const PortalContainerContext = createContext<HTMLElement | null>(null);

/**
 * Marks the editor tree so the scoped library CSS applies, and gives dialogs
 * and selects a portal target inside it instead of document.body.
 */
export function OntologyStyleScope({ children }: { children: ReactNode }) {
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);
  return (
    <div className="ontology-editor-host" style={{ display: 'contents' }}>
      <PortalContainerContext.Provider value={portalNode}>
        {children}
      </PortalContainerContext.Provider>
      <div
        ref={setPortalNode}
        className="pointer-events-none fixed inset-0 z-[100]"
      />
    </div>
  );
}

export function usePortalContainer(): HTMLElement | undefined {
  return useContext(PortalContainerContext) ?? undefined;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'flex h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
        {...props}
      />
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          'flex w-full rounded-lg border border-border-light bg-presentation px-3 py-2 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
        {...props}
      />
    );
  },
);

export function Spinner({ className, ...props }: { className?: string; 'aria-label'?: string }) {
  return <Loader2 className={cn('size-4 animate-spin', className)} aria-label={props['aria-label']} />;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'outline' | 'ghost';
  size?: 'default' | 'sm' | 'icon';
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'default', size = 'default', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center rounded-lg text-sm font-medium transition-colors disabled:opacity-40',
        size === 'icon' ? 'size-8' : size === 'sm' ? 'min-h-8 px-2.5' : 'min-h-10 px-3',
        variant === 'outline'
          ? 'border border-border-light bg-surface-primary hover:bg-surface-hover'
          : variant === 'ghost'
            ? 'hover:bg-surface-hover'
            : 'bg-primary text-primary-foreground hover:opacity-90',
        className,
      )}
      {...props}
    />
  );
});

export const ThemeContext = createContext({ theme: 'light' });
export function isDark(_theme?: string): boolean {
  return false;
}

type ToastItem = { id: number; message: string; status?: string };
const ToastCtx = createContext<{
  showToast: (input: { message: string; status?: string }) => void;
}>({ showToast: () => undefined });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<number[]>([]);
  const showToast = useCallback(
    ({ message, status }: { message: string; status?: string }) => {
      const id = Date.now();
      setItems((current) => [...current, { id, message, status }]);
      const timer = window.setTimeout(() => {
        timersRef.current = timersRef.current.filter((item) => item !== timer);
        setItems((current) => current.filter((item) => item.id !== id));
      }, 3200);
      timersRef.current.push(timer);
    },
    [],
  );
  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
    },
    [],
  );
  const api = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[200] flex flex-col gap-2">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'rounded-lg border px-3 py-2 text-sm shadow-lg',
              item.status === 'error'
                ? 'border-morandi-rose-200 bg-morandi-rose-50 text-morandi-rose-700'
                : 'border-morandi-sage-200 bg-morandi-sage-50 text-morandi-sage-700',
            )}
          >
            {item.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToastContext() {
  return useContext(ToastCtx);
}

export function OGDialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {children}
    </Dialog.Root>
  );
}

export function OGDialogTemplate({
  title,
  description,
  main,
  className,
  selection,
  leftButtons,
  showCancelButton = true,
  focusCancel = false,
  returnFocusTo,
}: {
  title: string;
  description?: string;
  main?: ReactNode;
  className?: string;
  leftButtons?: ReactNode;
  showCancelButton?: boolean;
  focusCancel?: boolean;
  returnFocusTo?: HTMLElement | null;
  buttons?: ReactNode;
  selection?:
    | ReactNode
    | {
        selectHandler: () => void;
        selectText: string;
        selectClasses?: string;
        isLoading?: boolean;
      };
}) {
  const localize = useLocalize();
  const portalContainer = usePortalContainer();
  const selectionAction =
    selection != null &&
    typeof selection === 'object' &&
    'selectHandler' in selection &&
    typeof selection.selectHandler === 'function'
      ? selection
      : null;
  return (
    <Dialog.Portal container={portalContainer}>
      <Dialog.Overlay className="pointer-events-auto fixed inset-0 z-[100] bg-morandi-stone-700/60" />
      <Dialog.Content
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.isConnected) {
            event.preventDefault();
            returnFocusTo.focus();
          }
        }}
        onOpenAutoFocus={(event) => {
          const content = event.currentTarget as HTMLElement | null;
          if (!content) {
            return;
          }
          const target = Array.from(
            content.querySelectorAll<HTMLElement>('input, textarea, select'),
          ).find(
            (element) =>
              !element.hasAttribute('disabled') &&
              element.getAttribute('type') !== 'hidden' &&
              element.offsetParent !== null,
          );
          if (!target) {
            return;
          }
          event.preventDefault();
          target.focus();
        }}
        className={cn(
          'pointer-events-auto fixed left-1/2 top-[5vh] z-[101] flex max-h-[90vh] w-11/12 -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary p-4 shadow-xl outline-none',
          className,
        )}
      >
        <div className="mb-3 flex shrink-0 items-start justify-between gap-2">
          <div>
            <Dialog.Title className="text-base font-semibold text-text-primary">{title}</Dialog.Title>
            {description ? (
              <Dialog.Description className="mt-1 text-sm text-text-secondary">
                {description}
              </Dialog.Description>
            ) : null}
          </div>
          <Dialog.Close asChild>
            <button
              type="button"
              className="rounded p-1 outline-none hover:bg-surface-hover focus:outline-none focus-visible:outline-none"
              aria-label={localize('com_ui_close')}
            >
              <X className="size-4" />
            </button>
          </Dialog.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-2">{main}</div>
        <div className="mt-4 flex shrink-0 flex-wrap items-center gap-2">
          {leftButtons}
          <div className="ml-auto flex gap-2">
            {showCancelButton ? (
              <Dialog.Close asChild>
                <Button type="button" variant="outline" autoFocus={focusCancel}>
                  {localize('com_ui_cancel')}
                </Button>
              </Dialog.Close>
            ) : null}
            {selectionAction ? (
              <Button
                type="button"
                className={selectionAction.selectClasses}
                disabled={selectionAction.isLoading}
                onClick={selectionAction.selectHandler}
              >
                {selectionAction.isLoading ? <Spinner /> : selectionAction.selectText}
              </Button>
            ) : (
              (selection as ReactNode)
            )}
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}

export const OGDialogClose = Dialog.Close;
export const OGDialogTitle = Dialog.Title;
export const OGDialogDescription = Dialog.Description;
export const OGDialogHeader = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={className}>{children}</div>
);
export const OGDialogFooter = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={className}>{children}</div>
);
export const OGDialogContent = Dialog.Content;

export function Select({
  value,
  onValueChange,
  disabled,
  children,
}: {
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      {children}
    </SelectPrimitive.Root>
  );
}

export function SelectTrigger({
  className,
  children,
  ...props
}: { className?: string; children: ReactNode; 'aria-label'?: string; title?: string }) {
  return (
    <SelectPrimitive.Trigger
      className={cn(
        'flex h-10 w-full items-center justify-between rounded-lg border border-border-light bg-surface-primary px-3 text-sm',
        '[&>span]:min-w-0 [&>span]:truncate',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon>
        <ChevronDown className="size-4 opacity-60" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

export function SelectValue({
  placeholder,
}: {
  placeholder?: string;
  key?: string;
}) {
  return <SelectPrimitive.Value placeholder={placeholder} />;
}

export function SelectContent({
  className,
  children,
  position,
  side,
  align,
  sideOffset,
  collisionPadding,
}: {
  className?: string;
  children: ReactNode;
  /** `popper` drops the list below the trigger instead of centring the selected item over it. */
  position?: 'item-aligned' | 'popper';
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  collisionPadding?: number;
}) {
  const portalContainer = usePortalContainer();
  return (
    <SelectPrimitive.Portal container={portalContainer}>
      <SelectPrimitive.Content
        position={position}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'pointer-events-auto z-[120] overflow-hidden rounded-lg border border-border-light bg-surface-primary shadow-lg',
          className,
        )}
      >
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectItem({
  value,
  children,
}: {
  value: string;
  children: ReactNode;
}) {
  return (
    <SelectPrimitive.Item
      value={value}
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-hover"
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator>
        <Check className="size-3.5" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-sm text-text-secondary', className)} {...props} />;
}

export function TooltipAnchor({
  description,
  render,
}: {
  description?: string;
  render: ReactNode;
  'aria-label'?: string;
}) {
  return <span title={description}>{render}</span>;
}
