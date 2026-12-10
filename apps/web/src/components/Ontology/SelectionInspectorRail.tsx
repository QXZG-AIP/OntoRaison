import type { ReactNode } from 'react';
import { useLocalize } from '~/hooks';
import OntologyInspector from './Inspector';
import type { GraphSelection } from './Inspector';
import type { OntologyModel } from './model';
import type { OntologyEntityTarget } from './Graph';
import type { DiagnosticsIndex } from './diagnostics';
import { PanelResizer, defaultInspectorWidth, useResizableWidth } from './PanelResizer';

const INSPECTOR_MIN_WIDTH = 256;
const INSPECTOR_MAX_WIDTH = 560;

type SelectionInspectorRailProps = {
  selection: GraphSelection | null;
  model: OntologyModel;
  source: string;
  onChange: (source: string, nextTarget?: OntologyEntityTarget | null, binding?: string) => void;
  /** Persist an inspector edit; resolves false when the save did not go through. */
  onPersistChange?: (source: string) => Promise<boolean | string | null>;
  /** Signals a just-created entity; the caller skips its next autosave debounce. */
  onDeferAutoSave?: () => void;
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
  bindingCanSave?: boolean;
  bindingDirty?: boolean;
  relationshipCreationDisabled?: boolean;
  readOnly?: boolean;
  onBindingContentChange?: (content: string) => void;
  onBindingSave?: () => void;
  onBindingCancel?: () => void;
  diagnostics?: DiagnosticsIndex | null;
};

/** Right-hand selection panel shared by Master / Product / Workspace. */
export default function SelectionInspectorRail({
  selection,
  model,
  source,
  onChange,
  onPersistChange,
  onDeferAutoSave,
  onSelectTarget,
  onClose,
  header,
  ontologyId,
  bindingContent = null,
  historicalBindingContent,
  bindingReadOnly = false,
  bindingSaving = false,
  bindingCanSave = false,
  bindingDirty = false,
  relationshipCreationDisabled = false,
  readOnly = false,
  onBindingContentChange,
  onBindingSave,
  onBindingCancel,
  diagnostics = null,
}: SelectionInspectorRailProps) {
  const localize = useLocalize();
  const { width, resizing, startResize, handleKeyDown } = useResizableWidth({
    initial: defaultInspectorWidth(),
    min: INSPECTOR_MIN_WIDTH,
    max: INSPECTOR_MAX_WIDTH,
    handleEdge: 'left',
    storageKey: 'ontology_inspector_width',
  });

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
            onPersistChange={onPersistChange}
            onDeferAutoSave={onDeferAutoSave}
            onSelectTarget={onSelectTarget}
            onClose={onClose}
            ontologyId={ontologyId}
            bindingContent={bindingContent}
            historicalBindingContent={historicalBindingContent}
            bindingReadOnly={bindingReadOnly}
            bindingSaving={bindingSaving}
            bindingCanSave={bindingCanSave}
            bindingDirty={bindingDirty}
            relationshipCreationDisabled={relationshipCreationDisabled}
            readOnly={readOnly}
            onBindingContentChange={onBindingContentChange}
            onBindingSave={onBindingSave}
            onBindingCancel={onBindingCancel}
            diagnostics={diagnostics}
          />
        </div>
      </aside>
    </>
  );
}
