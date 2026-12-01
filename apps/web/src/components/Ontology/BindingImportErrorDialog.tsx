import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import { CircleAlert } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { DiagnosticList, uniqueIssues } from './diagnostics/DiagnosticsSummary';
import type { LocatedIssue } from './diagnostics/types';
import { formatLocatedIssue } from './issues';

export type ImportFile = {
  fileName: string;
  kind: 'binding' | 'ontology' | 'zip';
};

export type ImportFailure = ImportFile & {
  reason?: string;
  nextStep: string;
  issues?: LocatedIssue[];
  writeUnconfirmed?: boolean;
};

export default function ImportErrorDialog({
  failure,
  onClose,
  onChooseFile,
}: {
  failure: ImportFailure;
  onClose: () => void;
  onChooseFile: () => void;
}) {
  const localize = useLocalize();
  const issues = uniqueIssues(failure.issues ?? []);
  const first = issues.find((issue) => issue.severity === 'error') ?? issues[0];
  const details = issues.filter((issue) => issue !== first);
  const groups = new Map<string | undefined, LocatedIssue[]>();
  for (const issue of details) {
    const group = groups.get(issue.document);
    if (group) group.push(issue);
    else groups.set(issue.document, [issue]);
  }
  const memberName = (name?: string) => name && name !== failure.fileName
    ? name === '<ontology>' ? localize('com_ui_ontology_import_current_document') : name
    : null;

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize(`com_ui_ontology_import_${failure.kind}_failed_title`)}
        description={failure.fileName}
        className="w-11/12 max-w-md [overflow-wrap:anywhere]"
        showCancelButton={false}
        main={
          <div className="max-h-[55vh] space-y-3 overflow-y-auto text-sm text-text-primary">
            {(failure.reason || first) && (
              <div className="flex gap-2 rounded-md border border-border-destructive bg-border-destructive/10 p-3">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-text-destructive" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  {failure.reason && <p className="font-medium text-text-destructive">{failure.reason}</p>}
                  {first && (
                    <>
                      {memberName(first.document) && <p className="text-xs text-text-secondary">{memberName(first.document)}</p>}
                      <p className="font-medium text-text-destructive">
                        {formatLocatedIssue(localize, first, { includeTarget: true })}
                      </p>
                    </>
                  )}
                </div>
              </div>
            )}
            {!failure.writeUnconfirmed && (
              <p className="text-text-secondary">{localize('com_ui_ontology_import_binding_no_write')}</p>
            )}
            <div>
              <p className="font-semibold">{localize('com_ui_ontology_import_next_step')}</p>
              <p>{failure.nextStep}</p>
            </div>
            {details.length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium">
                  {localize('com_ui_ontology_import_binding_view_details')}
                </summary>
                {[...groups].map(([document, group]) => (
                  <div key={document ?? ''} className="mt-2">
                    {memberName(document) && <p className="text-xs font-medium text-text-secondary">{memberName(document)}</p>}
                    <DiagnosticList issues={group} />
                  </div>
                ))}
              </details>
            )}
          </div>
        }
        selection={
          failure.writeUnconfirmed ? {
            selectHandler: onClose,
            selectText: localize('com_ui_close'),
          } : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {localize('com_ui_close')}
              </Button>
              <Button type="button" onClick={onChooseFile}>
                {localize('com_ui_ontology_diagnostic_reselect')}
              </Button>
            </>
          )
        }
      />
    </OGDialog>
  );
}
