import { useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { parse } from 'yaml';
import { useLocalize } from '~/hooks';
import caseYaml from '../../../../../examples/assembly-line-sim/case.yaml?raw';

const example = parse(caseYaml) as {
  id: string;
  title: string;
  summary: string;
};

export default function CaseGuideDialog({ onClose }: { onClose: () => void }) {
  const localize = useLocalize();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const title = localize('com_ui_ontology_case_example_title', { title: example.title });
  const prompt = localize('com_ui_ontology_case_prompt', { title, id: example.id });

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={title}
        description={localize('com_ui_ontology_case_summary', { summary: example.summary })}
        className="max-w-lg"
        main={
          <div className="space-y-3 text-sm text-text-secondary">
            <p>{localize('com_ui_ontology_case_requirements')}</p>
            <p>{localize('com_ui_ontology_case_handoff')}</p>
            <textarea
              aria-label={localize('com_ui_ontology_case_prompt_label')}
              className="w-full resize-y rounded-md border border-border-light bg-surface-secondary p-2 text-text-primary"
              readOnly
              rows={3}
              value={prompt}
              onFocus={(event) => event.currentTarget.select()}
            />
            <p role="status">
              {copyState === 'copied' && localize('com_ui_ontology_case_copied')}
              {copyState === 'manual' && localize('com_ui_ontology_case_copy_manual')}
            </p>
          </div>
        }
        selection={{
          selectHandler: () => void copyPrompt(),
          selectText: localize('com_ui_ontology_case_copy'),
        }}
      />
    </OGDialog>
  );
}
