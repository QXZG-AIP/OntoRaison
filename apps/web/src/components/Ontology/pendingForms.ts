import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';

type CommitMode = 'onBlur' | 'onConfirm';

export const PendingFormContext = createContext<((mode: CommitMode) => () => void) | null>(null);

/** Track field buffers and dialogs that have edits outside the working YAML. */
export function useWorkspaceForms() {
  const [counts, setCounts] = useState({ onBlur: 0, onConfirm: 0 });
  const register = useCallback((mode: CommitMode) => {
    setCounts((current) => ({ ...current, [mode]: current[mode] + 1 }));
    return () => setCounts((current) => ({ ...current, [mode]: current[mode] - 1 }));
  }, []);
  return { register, dirty: counts.onBlur + counts.onConfirm > 0, needsConfirmation: counts.onConfirm > 0 };
}

export function usePendingForm(dirty: boolean, mode: CommitMode = 'onConfirm') {
  const register = useContext(PendingFormContext);
  useLayoutEffect(() => {
    if (dirty) return register?.(mode);
  }, [dirty, mode, register]);
}
