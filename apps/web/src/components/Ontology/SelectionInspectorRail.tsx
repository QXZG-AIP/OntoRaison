import type { PendingInspectorEdit } from './inspectorChanges';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useLocalize } from '~/hooks';
import OntologyInspector, { selectionConfirmationProgress } from './Inspector';
import type { GraphSelection } from './Inspector';
import type { OntologyModel } from './model';
import type { OntologyEntityTarget } from './Graph';
import type { DiagnosticsIndex } from './diagnostics';
import { buildConfirmationIndex } from './confirmations';
import type { TOntologyConfirmation, TOntologyConfirmationSummary } from '@ontology/shared';
import { PanelResizer, defaultInspectorWidth, useResizableWidth } from './PanelResizer';

const INSPECTOR_MIN_WIDTH = 256;
const INSPECTOR_MAX_WIDTH = 560;

type SelectionInspectorRailProps = {
  selection: GraphSelection | null;
  model: OntologyModel;
  source: string;
  onChange: (source: string, nextTarget?: OntologyEntityTarget | null, binding?: string) => void;
  onPendingEdit?: (edit: PendingInspectorEdit | null) => void;
  onSelectTarget: (target: OntologyEntityTarget) => void;
  onClose: () => void;
  /** Optional strip above the inspector (status, actions, etc.) */
  header?: ReactNode;
  ontologyId?: string | null;
  /** Current paired binding YAML. Null when this ontology has no binding yet. */
  bindingContent?: string | null;
  historicalBindingContent?: string | null;
  bindingReadOnly?: boolean;
  bindingSaving?: boolean;
  bindingDirty?: boolean;
  relationshipCreationDisabled?: boolean;
  readOnly?: boolean;
  onBindingContentChange?: (content: string) => void;
  onBindingCancel?: () => void;
  diagnostics?: DiagnosticsIndex | null;
  /** 口径确认记录；用于标题进度与字段旁核验控件。 */
  confirmations?: TOntologyConfirmation[] | null;
  confirmationSummary?: TOntologyConfirmationSummary | null;
  showConfirmations?: boolean;
  /** 手动切换核验状态：待核验→确认，已核验→撤销。 */
  onToggleConfirmation?: (unitIds: string[], nextConfirmed: boolean) => void;
};

/** Right-hand selection panel shared by Master / Product / Workspace. */
export default function SelectionInspectorRail({
  selection,
  model,
  source,
  onChange,
  onPendingEdit,
  onSelectTarget,
  onClose,
  header,
  ontologyId,
  bindingContent = null,
  historicalBindingContent,
  bindingReadOnly = false,
  bindingSaving = false,
  bindingDirty = false,
  relationshipCreationDisabled = false,
  readOnly = false,
  onBindingContentChange,
  onBindingCancel,
  diagnostics = null,
  confirmations = null,
  confirmationSummary = null,
  showConfirmations = true,
  onToggleConfirmation,
}: SelectionInspectorRailProps) {
  const localize = useLocalize();
  const { width, resizing, startResize, handleKeyDown } = useResizableWidth({
    initial: defaultInspectorWidth(),
    min: INSPECTOR_MIN_WIDTH,
    max: INSPECTOR_MAX_WIDTH,
    handleEdge: 'left',
    storageKey: 'ontology_inspector_width',
  });
  const confirmationIndex = useMemo(
    () => buildConfirmationIndex(confirmations, confirmationSummary),
    [confirmations, confirmationSummary],
  );
  const confirmationProgress = useMemo(
    () =>
      selection && showConfirmations
        ? selectionConfirmationProgress(selection, confirmationIndex, model)
        : null,
    [selection, showConfirmations, confirmationIndex, model],
  );

  if (!selection || model.error) {
    return null;
  }

  return (
    <>
      <PanelResizer
        resizing={resizing}
        width={width}
        min={INSPECTOR_MIN_WIDTH}
        max={INSPECTOR_MAX_WIDTH}
        onPointerDown={startResize}
        onKeyDown={handleKeyDown}
        label={localize('com_ui_resize_panel')}
      />
      <aside
        style={{ width }}
        className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-l border-border-light bg-surface-primary"
      >
        {header ? (
          <div className="shrink-0 space-y-3 border-b border-border-light p-3">{header}</div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <OntologyInspector
            variant="panel"
            selection={selection}
            model={model}
            source={source}
            onChange={onChange}
            onPendingEdit={onPendingEdit}
            onSelectTarget={onSelectTarget}
            onClose={onClose}
            ontologyId={ontologyId}
            bindingContent={bindingContent}
            historicalBindingContent={historicalBindingContent}
            bindingReadOnly={bindingReadOnly}
            bindingSaving={bindingSaving}
            bindingDirty={bindingDirty}
            relationshipCreationDisabled={relationshipCreationDisabled}
            readOnly={readOnly}
            onBindingContentChange={onBindingContentChange}
            onBindingCancel={onBindingCancel}
            diagnostics={diagnostics}
            confirmationProgress={confirmationProgress}
            confirmationIndex={confirmationIndex}
            showConfirmations={showConfirmations}
            onToggleConfirmation={onToggleConfirmation}
          />
        </div>
      </aside>
    </>
  );
}
