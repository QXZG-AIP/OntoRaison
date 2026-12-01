import { useRef, useState } from 'react';
import { FileUp, Plus } from 'lucide-react';
import type { ChangeEvent } from 'react';
import type { OntologyMetadata } from '../model';
import { useCreateOntologyBindingMutation } from '~/data-provider';
import { createBindingSkeleton } from './model';
import { useLocalize } from '~/hooks';

interface BindingImportProps {
  ontologyId: string;
  metadata: OntologyMetadata;
  onCreated: (bindingId: string) => void;
  onCancel?: () => void;
}

function errorMessage(error: unknown): string {
  const response = (error as { response?: { data?: { message?: string } } }).response;
  return response?.data?.message ?? (error instanceof Error ? error.message : String(error));
}

export default function BindingImport({
  ontologyId,
  metadata,
  onCreated,
  onCancel,
}: BindingImportProps) {
  const localize = useLocalize();
  const fileRef = useRef<HTMLInputElement>(null);
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const createMutation = useCreateOntologyBindingMutation();

  const submit = (nextContent: string) => {
    setError('');
    createMutation.mutate(
      { ontologyId, content: nextContent },
      {
        onSuccess: (result) => onCreated(result.binding.id),
        onError: (mutationError) => setError(errorMessage(mutationError)),
      },
    );
  };

  const readFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    void file.text().then(setContent);
  };

  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-surface-secondary p-3 text-xs leading-5 text-text-secondary">
        {localize('com_ui_ontology_binding_empty')}
      </p>
      <textarea
        value={content}
        onChange={(event) => setContent(event.target.value)}
        rows={10}
        spellCheck={false}
        placeholder={localize('com_ui_ontology_binding_import_placeholder')}
        aria-label={localize('com_ui_ontology_binding_import')}
        className="w-full resize-y rounded-lg border border-border-light bg-presentation px-3 py-2 font-mono text-xs leading-5 text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary"
      />
      <input
        ref={fileRef}
        type="file"
        accept=".yaml,.yml,text/yaml"
        className="hidden"
        onChange={readFile}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex min-h-9 items-center gap-1.5 rounded-lg border border-border-light px-3 text-xs text-text-primary hover:bg-surface-hover"
        >
          <FileUp className="size-3.5" aria-hidden="true" />
          {localize('com_ui_ontology_binding_choose_file')}
        </button>
        <button
          type="button"
          disabled={!content.trim() || createMutation.isLoading}
          onClick={() => submit(content)}
          className="flex min-h-9 flex-1 items-center justify-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          {localize('com_ui_ontology_binding_import')}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={createMutation.isLoading}
          onClick={() => submit(createBindingSkeleton(metadata))}
          className="flex min-h-9 items-center gap-1.5 rounded-lg border border-dashed border-border-medium px-3 text-xs text-text-secondary hover:bg-surface-hover disabled:opacity-50"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {localize('com_ui_ontology_binding_create_blank')}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-9 rounded-lg px-3 text-xs text-text-secondary hover:bg-surface-hover"
          >
            {localize('com_ui_cancel')}
          </button>
        )}
      </div>
      {error && (
        <p className="rounded-lg border border-border-destructive p-3 text-xs leading-5 text-text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
