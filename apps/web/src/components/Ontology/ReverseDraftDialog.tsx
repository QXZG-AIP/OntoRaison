import { useMemo, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { Button, useToastContext } from '@librechat/client';
import { api } from '~/api/client';
import { useGetDatasourcesQuery, useCreateOntologyMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

type ReverseDraftResponse = {
  draft: {
    ontology: { content: string; suggestedName: string };
    binding: { content: string; datasourceAlias: string };
    coverage: { tables: number; matched: number; unmatchedTables: string[]; ambiguousClasses: string[] };
    warnings: string[];
  };
};

type DatasourceOption = { id: string; name: string; dbtype: string };

/**
 * "Generate from database" — the editor entry for reverse generation.
 *
 * Three steps in one dialog: pick a registered datasource, preview what matched
 * (in business words), confirm creating the ontology. The created document is a
 * regular draft; the user reviews and publishes it through the normal flow,
 * which is exactly what "material, not an ontology" means in the UI.
 */
export default function ReverseDraftDialog({ onClose }: { onClose: () => void }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const listQuery = useGetDatasourcesQuery();
  const createMutation = useCreateOntologyMutation();
  const [datasourceId, setDatasourceId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReverseDraftResponse['draft'] | null>(null);

  const datasources: DatasourceOption[] = useMemo(() => {
    const list = (listQuery.data as { datasources?: DatasourceOption[] } | undefined)?.datasources;
    return Array.isArray(list) ? list.filter((item) => item.id && item.name) : [];
  }, [listQuery.data]);

  const generate = async () => {
    const selected = datasources.find((item) => item.id === datasourceId);
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<ReverseDraftResponse>('/ontologies/generate/draft', {
        datasource: selected.name,
      });
      setDraft(response.data.draft);
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string } } }).response?.data;
      setError(data?.message ?? localize('com_ui_ontology_reverse_failed'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await createMutation.mutateAsync({
        content: draft.ontology.content,
        bindingContent: draft.binding.content,
        displayName: draft.ontology.suggestedName,
        source: 'manual',
      });
      showToast({ status: 'success', message: localize('com_ui_ontology_reverse_created') });
      onClose();
    } catch {
      showToast({ status: 'error', message: localize('com_ui_ontology_reverse_create_failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={localize('com_ui_ontology_reverse_title')}>
      <div className="max-h-[80vh] w-[min(36rem,92vw)] overflow-y-auto rounded-xl border border-border-light bg-surface-primary p-5 shadow-xl">
        <div className="flex items-center gap-2">
          <Wand2 className="size-5 text-text-secondary" aria-hidden />
          <h3 className="text-base font-semibold text-text-primary">
            {localize('com_ui_ontology_reverse_title')}
          </h3>
        </div>
        <p className="mt-2 text-sm text-text-secondary">
          {localize('com_ui_ontology_reverse_intro')}
        </p>

        {!draft ? (
          <>
            <label className="mt-4 block text-sm font-medium text-text-primary" htmlFor="reverse-datasource">
              {localize('com_ui_ontology_reverse_pick')}
            </label>
            <select
              id="reverse-datasource"
              value={datasourceId}
              onChange={(event) => setDatasourceId(event.target.value)}
              className="mt-1 w-full rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-primary"
            >
              <option value="">{localize('com_ui_ontology_reverse_pick_placeholder')}</option>
              {datasources.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.dbtype})
                </option>
              ))}
            </select>
            {datasources.length === 0 && !listQuery.isLoading && (
              <p className="mt-2 text-xs text-text-secondary">
                {localize('com_ui_ontology_reverse_no_datasource')}
              </p>
            )}
            {error && (
              <p role="alert" className="mt-3 rounded-md border border-border-light bg-surface-secondary/40 p-2 text-xs text-text-primary">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
                {localize('com_ui_ontology_reverse_cancel')}
              </Button>
              <Button size="sm" onClick={() => void generate()} disabled={busy || !datasourceId}>
                {busy ? localize('com_ui_ontology_reverse_busy') : localize('com_ui_ontology_reverse_generate')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-4 space-y-2 rounded-md border border-border-light bg-surface-secondary/40 p-3 text-sm">
              <p className="text-text-primary">
                {localize('com_ui_ontology_reverse_coverage', {
                  matched: draft.coverage.matched,
                  tables: draft.coverage.tables,
                })}
              </p>
              {draft.coverage.unmatchedTables.length > 0 && (
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_ontology_reverse_unmatched', { tables: draft.coverage.unmatchedTables.join(', ') })}
                </p>
              )}
              {draft.coverage.ambiguousClasses.length > 0 && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {localize('com_ui_ontology_reverse_ambiguous', { tables: draft.coverage.ambiguousClasses.join(', ') })}
                </p>
              )}
              {draft.warnings.length > 0 && (
                <ul className="list-disc pl-4 text-xs text-text-secondary">
                  {draft.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              )}
              <p className="text-xs text-text-secondary">
                {localize('com_ui_ontology_reverse_material_note')}
              </p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
                {localize('com_ui_ontology_reverse_cancel')}
              </Button>
              <Button size="sm" onClick={() => void confirm()} disabled={busy || draft.coverage.matched === 0}>
                {busy ? localize('com_ui_ontology_reverse_busy') : localize('com_ui_ontology_reverse_confirm')}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
