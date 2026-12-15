import { useEffect, useState } from 'react';
import { Info, X } from 'lucide-react';
import { useLocalize } from '~/hooks';

/** Remembers that the reader has seen the "you mostly just ask" hint. */
export const GRAPH_HINT_STORAGE_KEY = 'ontoraison.graph-hint.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** True when the hint was already dismissed in this browser. */
export function readGraphHintDismissed(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(GRAPH_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers the dismissal so the hint stays out of the way afterwards. */
export function dismissGraphHint(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(GRAPH_HINT_STORAGE_KEY, '1');
  } catch {
    // A blocked storage must not break the editor.
  }
}

/**
 * First-visit hint for the graph view.
 *
 * The graph is an advanced surface: a reader who only wants answers should
 * know they never have to touch it. The hint says so once, then gets out of
 * the way.
 */
export default function FirstVisitHint({ ontologyId }: { ontologyId: string | null }) {
  const localize = useLocalize();
  const [dismissed, setDismissed] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ontologyId) {
      return;
    }
    setDismissed(readGraphHintDismissed());
    setReady(true);
  }, [ontologyId]);

  if (!ontologyId || !ready || dismissed) {
    return null;
  }

  return (
    <div className="flex shrink-0 items-start gap-2 border-b border-border-light bg-surface-secondary/60 px-3 py-2 text-xs text-text-secondary">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-5">
        <p className="font-medium text-text-primary">{localize('com_ui_ontology_first_visit_title')}</p>
        <p>{localize('com_ui_ontology_first_visit_body')}</p>
      </div>
      <button
        type="button"
        onClick={() => {
          dismissGraphHint();
          setDismissed(true);
        }}
        className="shrink-0 rounded p-1 hover:bg-surface-hover"
        aria-label={localize('com_ui_ontology_first_visit_dismiss')}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
