import { useRef, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, useToastContext } from '@librechat/client';
import { api } from '~/api/client';
import { QueryKeys } from '~/shims/data-provider';
import { useLocalize } from '~/hooks';

type ImportResult = {
  datasource: { id: string; name: string };
  table: string;
  rowCount: number;
  columnCount: number;
  skippedRows: number;
};

/**
 * CSV upload → read-only SQLite datasource.
 *
 * The endpoint parses, infers types and registers; this dialog only picks the
 * file, shows the outcome in business words, and refreshes the list. Errors
 * surface the API's message verbatim — it already names the recovery action
 * (save the sheet as CSV, split the file, fix the ragged rows).
 */
export default function CsvImportDialog({ onClose }: { onClose: () => void }) {
  const localize = useLocalize();
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const body = await file.arrayBuffer();
      const response = await api.post<ImportResult>('/datasources/import', body, {
        headers: {
          'content-type': 'text/csv',
          'x-file-name': encodeURIComponent(file.name),
        },
      });
      setResult(response.data);
      void queryClient.invalidateQueries([QueryKeys.datasources]);
    } catch (err) {
      const data = (err as { response?: { data?: { error?: string; code?: string } } }).response?.data;
      setError(data?.error ?? localize('com_ui_datasource_import_failed'));
    } finally {
      setBusy(false);
    }
  };

  const onPick = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    void upload(file);
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={localize('com_ui_datasource_import_title')}>
      <div className="w-[min(28rem,92vw)] rounded-xl border border-border-light bg-surface-primary p-5 shadow-xl">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="size-5 text-text-secondary" aria-hidden />
          <h3 className="text-base font-semibold text-text-primary">
            {localize('com_ui_datasource_import_title')}
          </h3>
        </div>

        {result ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-text-primary">
              {localize('com_ui_datasource_import_done', {
                name: result.datasource.name,
                rows: result.rowCount,
                columns: result.columnCount,
              })}
            </p>
            {result.skippedRows > 0 && (
              <p className="text-xs text-text-secondary">
                {localize('com_ui_datasource_import_skipped', { count: result.skippedRows })}
              </p>
            )}
            <p className="text-xs text-text-secondary">
              {localize('com_ui_datasource_import_done_hint')}
            </p>
            <div className="flex justify-end">
              <Button size="sm" onClick={onClose}>
                {localize('com_ui_datasource_import_close')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm text-text-secondary">
              {localize('com_ui_datasource_import_intro')}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv,.txt"
              className="hidden"
              onChange={(event) => void onPick(event.target.files)}
            />
            {error && (
              <p role="alert" className="mt-3 rounded-md border border-border-light bg-surface-secondary/40 p-2 text-xs text-text-primary">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
                {localize('com_ui_datasource_import_close')}
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => inputRef.current?.click()} disabled={busy}>
                <Upload className="size-4" aria-hidden />
                {busy ? localize('com_ui_datasource_import_busy') : localize('com_ui_datasource_import_pick')}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}