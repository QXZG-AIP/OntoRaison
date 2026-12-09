import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  TOntologyBinding,
  TOntologyDetail,
  TOntologyListResponse,
  TOntologyResponse,
} from '@ontology/shared';
import { api } from '~/api/client';
import { QueryKeys } from '~/shims/data-provider';

/** How often an idle editor checks whether an agent wrote a newer revision. */
const ONTOLOGY_REMOTE_SYNC_MS = 3000;

export type RemoteChangePayload = {
  ontology: TOntologyDetail;
  binding: TOntologyBinding | null;
  revision: number;
  bindingRevision: number;
};

type RemoteSyncInput = {
  ontologyId: string | null;
  /** False while viewing history, another page tab, or a conflict dialog. */
  enabled: boolean;
  dirty: boolean;
  bindingDirty: boolean;
  saving: boolean;
  savedRevision: number;
  savedBindingRevision: number;
  /** Latest ontology already loaded in the editor; used for binding-only ticks. */
  currentOntology: TOntologyDetail | null;
  applyRemote: (ontology: TOntologyDetail, binding: TOntologyBinding | null) => void;
  onRemoteChange: (payload: RemoteChangePayload) => void;
  /** Runs synchronously before the remote document replaces the draft. */
  onBeforeApply: () => void;
  /** The full document failed. This revision is not requested again. */
  onDetailError?: (error: unknown) => void;
};

type OntologyRevisionResponse = {
  id: string;
  revision: number;
  bindingRevision?: number;
};

function isRequestCanceled(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as { code?: string; name?: string };
  return (
    candidate.code === 'ERR_CANCELED' ||
    candidate.name === 'CanceledError' ||
    candidate.name === 'AbortError'
  );
}

/**
 * Polls the open ontology while the editor is mounted.
 * A tick reads only `{ id, revision, bindingRevision }`; the full documents are
 * fetched once either revision moves. Local edits are never overwritten: the
 * hook reports a conflict and the workspace asks the user which side to keep.
 */
export function useOntologyRemoteSync(input: RemoteSyncInput): void {
  const queryClient = useQueryClient();
  const inputRef = useRef(input);
  inputRef.current = input;
  const { ontologyId, enabled } = input;

  useEffect(() => {
    if (!ontologyId || !enabled) {
      return;
    }

    let disposed = false;
    let timer: number | undefined;
    let active: AbortController | null = null;
    /** A document fetch that already failed. Later polls keep reading /revision only. */
    let failedRevision = 0;
    /** A binding-only failure already surfaced for this baseline. */
    let lastReportedBindingRevision = -1;

    const clearTimer = () => {
      if (timer === undefined) {
        return;
      }
      window.clearTimeout(timer);
      timer = undefined;
    };

    const schedule = (delay: number) => {
      if (disposed || document.hidden) {
        return;
      }
      clearTimer();
      timer = window.setTimeout(() => {
        timer = undefined;
        void poll();
      }, delay);
    };

    const poll = async () => {
      if (disposed || document.hidden) {
        return;
      }
      const snapshot = inputRef.current;
      if (
        snapshot.ontologyId !== ontologyId ||
        !snapshot.enabled ||
        snapshot.saving ||
        snapshot.savedRevision < 1
      ) {
        schedule(ONTOLOGY_REMOTE_SYNC_MS);
        return;
      }

      const seenRevision = snapshot.savedRevision;
      const seenBindingRevision = snapshot.savedBindingRevision;
      active?.abort();
      const controller = new AbortController();
      active = controller;
      let detailRevision = 0;

      try {
        const head = await api.get<OntologyRevisionResponse>(`/ontologies/${ontologyId}/revision`, {
          signal: controller.signal,
        });
        if (disposed || active !== controller) {
          return;
        }
        const nextBindingRevision = head.data.bindingRevision ?? 0;
        const ontologyMoved = head.data.revision > seenRevision;
        const bindingMoved = nextBindingRevision > seenBindingRevision;
        const afterHead = inputRef.current;
        if (
          afterHead.ontologyId !== ontologyId ||
          !afterHead.enabled ||
          afterHead.saving ||
          afterHead.savedRevision !== seenRevision ||
          afterHead.savedBindingRevision !== seenBindingRevision
        ) {
          return;
        }
        if (head.data.id !== ontologyId || (!ontologyMoved && !bindingMoved)) {
          return;
        }
        if (head.data.revision === failedRevision && !bindingMoved) {
          return;
        }

        detailRevision = ontologyMoved ? head.data.revision : 0;
        const [full, bindingResponse] = await Promise.all([
          ontologyMoved
            ? api.get<TOntologyResponse>(`/ontologies/${ontologyId}`, {
                signal: controller.signal,
              })
            : Promise.resolve(null),
          ontologyMoved || bindingMoved
            ? api.get<{ bindings: TOntologyBinding[] }>(`/ontologies/${ontologyId}/bindings`, {
                signal: controller.signal,
              })
            : Promise.resolve(null),
        ]);
        if (disposed || active !== controller) {
          return;
        }
        const afterFull = inputRef.current;
        if (
          afterFull.ontologyId !== ontologyId ||
          !afterFull.enabled ||
          afterFull.saving ||
          afterFull.savedRevision !== seenRevision ||
          afterFull.savedBindingRevision !== seenBindingRevision
        ) {
          return;
        }

        const ontology = full?.data.ontology ?? snapshot.currentOntology;
        if (!ontology || ontology.id !== ontologyId) {
          return;
        }
        const binding = bindingResponse?.data.bindings[0] ?? null;
        // The server reports the maximum revision across all bindings; the
        // editor only tracks its paired binding. A different binding moving
        // must not trigger an apply or a conflict for this one.
        if (!ontologyMoved && (binding?.revision ?? 0) <= seenBindingRevision) {
          return;
        }

        // An agent publish appends a version row without touching this editor's
        // cached version list, so the dropdown and head would stay stale until a
        // remount. Refresh them whenever the remote document moved.
        if (ontologyMoved) {
          void queryClient.invalidateQueries([QueryKeys.ontologyVersions, ontologyId]);
        }

        if (afterFull.dirty || afterFull.bindingDirty) {
          afterFull.onRemoteChange({
            ontology,
            binding,
            revision: head.data.revision,
            bindingRevision: nextBindingRevision,
          });
          return;
        }

        failedRevision = 0;
        if (ontologyMoved) {
          afterFull.onBeforeApply();
        }
        afterFull.applyRemote(ontology, binding);
        if (full) {
          queryClient.setQueryData([QueryKeys.ontology, ontologyId], full.data);
          queryClient.setQueryData<TOntologyListResponse>([QueryKeys.ontologies], (current) => {
            if (!current) {
              return current;
            }
            const {
              content: _content,
              contentBytes: _contentBytes,
              products: _products,
              ...listItem
            } = ontology;
            return {
              ...current,
              ontologies: current.ontologies.map((item) =>
                item.id === ontologyId ? listItem : item,
              ),
            };
          });
        }
      } catch (error) {
        if (disposed || isRequestCanceled(error)) {
          return;
        }
        if (detailRevision > 0) {
          failedRevision = detailRevision;
          inputRef.current.onDetailError?.(error);
        } else if (lastReportedBindingRevision !== seenBindingRevision) {
          lastReportedBindingRevision = seenBindingRevision;
          inputRef.current.onDetailError?.(error);
        }
      } finally {
        const ownsRequest = active === controller;
        if (ownsRequest) {
          active = null;
        }
        if (!disposed && !document.hidden && ownsRequest) {
          schedule(ONTOLOGY_REMOTE_SYNC_MS);
        }
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        clearTimer();
        active?.abort();
        active = null;
        return;
      }
      clearTimer();
      void poll();
    };

    document.addEventListener('visibilitychange', onVisibility);
    schedule(ONTOLOGY_REMOTE_SYNC_MS);

    return () => {
      disposed = true;
      clearTimer();
      active?.abort();
      active = null;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, ontologyId, queryClient]);
}
