import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import { useLocalize } from '~/hooks';

type SavePrompt = {
  ontologyId: string;
  returnFocusTo: HTMLElement | null;
  resolve: (description: string | null) => void;
};

export function useVersionSaveDialog(ontologyId: string | null) {
  const localize = useLocalize();
  const descriptionId = useId();
  const [prompt, setPrompt] = useState<SavePrompt | null>(null);
  const pending = useRef<SavePrompt | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const previousAttempt = useRef('');

  const finish = useCallback((value: string | null) => {
    pending.current?.resolve(value);
    pending.current = null;
    setPrompt(null);
    previousAttempt.current = value ?? '';
  }, []);

  useEffect(() => {
    setPrompt(null);
    previousAttempt.current = '';
    return () => {
      pending.current?.resolve(null);
      pending.current = null;
    };
  }, [ontologyId]);

  const ask = useCallback(() => {
    if (!ontologyId || pending.current) return Promise.resolve(null);
    return new Promise<string | null>((resolve) => {
      const request = {
        ontologyId,
        returnFocusTo: document.activeElement instanceof HTMLElement ? document.activeElement : null,
        resolve,
      };
      pending.current = request;
      setPrompt(request);
    });
  }, [ontologyId]);

  const clearDescription = useCallback(() => { previousAttempt.current = ''; }, []);
  const dialog = prompt && prompt.ontologyId === ontologyId ? (
    <OGDialog open onOpenChange={(open) => { if (!open) finish(null); }}>
      <OGDialogTemplate
        title={localize('com_ui_ontology_save_version')}
        className="w-11/12 max-w-lg"
        returnFocusTo={prompt.returnFocusTo}
        main={
          <div className="space-y-2">
            <label htmlFor={descriptionId} className="block text-sm font-medium text-text-primary">
              {localize('com_ui_ontology_change_description')}
            </label>
            <textarea id={descriptionId} ref={textarea} rows={5} autoFocus defaultValue={previousAttempt.current}
              className="block max-h-[45vh] min-h-24 w-full resize-y rounded-lg border border-border-light bg-presentation px-3 py-2 text-sm leading-relaxed text-text-primary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary" />
          </div>
        }
        selection={
          <Button type="button" onClick={() => finish(textarea.current?.value.trim() ?? '')}>
            {localize('com_ui_ontology_confirm_save')}
          </Button>
        }
      />
    </OGDialog>
  ) : null;

  return { ask, clearDescription, dialog };
}
