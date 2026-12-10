import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@librechat/client';
import OntologyInspector from './Inspector';
import type { GraphSelection } from './Inspector';
import { parseOntology, validateOntology } from './model';
import type { PendingInspectorEdit } from './inspectorChanges';

vi.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const showToast = vi.fn();
vi.mock('@librechat/client', async () => {
  const actual = await vi.importActual<typeof import('@librechat/client')>('@librechat/client');
  return {
    ...actual,
    useToastContext: () => ({ showToast }),
  };
});

const source = `ontology: factory
version: "1"
displayName: Factory
classes:
  Product:
    displayName: Product
    description: A product
`;

const model = parseOntology(source);
const productSelection: GraphSelection = { kind: 'class', value: model.classes[0] };

type RenderOptions = {
  onPendingEdit?: (edit: PendingInspectorEdit | null) => void;
  readOnly?: boolean;
};

function renderInspector(options: RenderOptions = {}) {
  const onChange = vi.fn();
  render(
    <ToastProvider>
      <OntologyInspector
        selection={productSelection}
        model={model}
        source={source}
        onChange={onChange}
        onPendingEdit={options.onPendingEdit}
        onSelectTarget={vi.fn()}
        onClose={vi.fn()}
        readOnly={options.readOnly}
      />
    </ToastProvider>,
  );
  return onChange;
}

describe('OntologyInspector workspace edits', () => {
  it('puts edited fields into the workspace without a second Save button', () => {
    const onChange = renderInspector();
    expect(screen.queryByRole('button', { name: 'com_ui_save' })).toBeNull();
    fireEvent.change(screen.getByLabelText('com_ui_ontology_display_name'), {
      target: { value: 'Goods' },
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toContain('displayName: Goods');
  });

  it('puts an accepted alias into the working ontology', () => {
    const onChange = renderInspector();
    const aliasInput = screen.getByLabelText('com_ui_ontology_aliases');
    fireEvent.change(aliasInput, { target: { value: 'Goods' } });
    fireEvent.keyDown(aliasInput, { key: 'Enter' });
    expect(parseOntology(onChange.mock.calls[0][0]).classes[0].aliases).toEqual(['Goods']);
  });

  it('greys out and disables the details while viewing history', () => {
    renderInspector({ readOnly: true });

    expect(screen.getByLabelText('com_ui_ontology_display_name')).toBeDisabled();
    expect(screen.getByTestId('alias-input').querySelector('input')).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_delete' })).toBeNull();
    expect(document.querySelector('[aria-readonly="true"]')).not.toBeNull();
  });

  it('exposes a complete child form to the toolbar before Add is clicked', async () => {
    const onPendingEdit = vi.fn();
    const onChange = renderInspector({ onPendingEdit });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_property_section' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_class_add_property' }));
    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_internal_name'), {
      target: { value: 'sku' },
    });

    expect(onChange).not.toHaveBeenCalled();
    expect(onPendingEdit.mock.lastCall?.[0]?.apply).toEqual(expect.any(Function));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.calls[0][0]).toContain('sku');
  });

  it('creates a function from the sidebar form with the user-authored labels', () => {
    const onChange = renderInspector();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_function_section' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_class_add_function' }));
    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_internal_name'), {
      target: { value: 'run' },
    });
    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_display_name'), {
      target: { value: 'Run' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const created = onChange.mock.calls[0][0] as string;
    expect(created).toContain('displayName: Run');
    expect(validateOntology(created)).toEqual([]);
  });

  it('rejects deleting a primary-key mapped property from the class list', () => {
    showToast.mockClear();
    const pkSource = source.replace(
      'description: A product',
      `description: A product
    properties:
      warehouseId:
        datatype: string`,
    );
    const pkModel = parseOntology(pkSource);
    const pkClass = pkModel.classes[0];
    const binding = `
datasources: { ds: { queries: { q: { columns: { id: bigint } } } } }
classBindings:
  Product:
    source: ds.queries.q
    keys: { primary: [id] }
    mappings: { warehouseId: id }
relationshipBindings: {}
`;
    const onChange = vi.fn();
    render(
      <ToastProvider>
        <OntologyInspector
          selection={{ kind: 'class', value: pkClass }}
          model={pkModel}
          source={pkSource}
          bindingContent={binding}
          onChange={onChange}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_property_section' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_delete warehouseId',
      }),
    );

    expect(showToast).toHaveBeenCalledWith({
      status: 'error',
      message: 'com_ui_ontology_delete_property_pk_blocked',
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps Add disabled until the new entry has an ID and a display name', () => {
    renderInspector();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_function_section' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_class_add_function' }));

    const save = screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_internal_name'), {
      target: { value: 'run' },
    });
    expect(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' })).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_display_name'), {
      target: { value: 'Run' },
    });
    expect(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' })).toBeEnabled();
  });

  it('shows an invalid identifier under the field only, not again under Save', () => {
    const onPendingEdit = vi.fn();
    const onChange = renderInspector({ onPendingEdit });

    fireEvent.change(screen.getByPlaceholderText('com_ui_ontology_internal_name'), {
      target: { value: '4123' },
    });
    expect(screen.getAllByText('com_ui_ontology_identifier_invalid')).toHaveLength(1);

    expect(onPendingEdit.mock.lastCall?.[0]).toEqual({ apply: null });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByText('com_ui_ontology_identifier_invalid')).toHaveLength(1);
  });
});

describe('OntologyInspector standard tabs', () => {
  const standardSource = `ontology: factory
version: "1"
displayName: Factory
classes:
  Line:
    displayName: 生产线
metrics:
  efficiency:
    displayName: 效率
    description: 产出除以计划产出
    guidance: 产出除以计划产出
    facts: [Line]
    judgedBy: [sla]
  quality:
    displayName: 质量
    description: 不良率
    guidance: 不良率
    facts: [Line]
standards:
  sla:
    displayName: SLA
    description: 服务等级
    definition: 响应时间不高于 2 小时
  target:
    displayName: 目标
    description: 目标值
    definition: 达到目标值
`;

  /** Renders the standard panel and re-parses after each edit, like the workspace does. */
  function renderStandard() {
    const onChange = vi.fn();
    const standardModel = parseOntology(standardSource);
    const selection: GraphSelection = {
      kind: 'standard',
      value: standardModel.standards.find((item) => item.name === 'sla')!,
    };
    const view = render(
      <ToastProvider>
        <OntologyInspector
          selection={selection}
          model={standardModel}
          source={standardSource}
          onChange={onChange}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </ToastProvider>,
    );
    return { onChange, view };
  }

  it('separates the definition from the metrics it judges', () => {
    renderStandard();

    expect(screen.getByLabelText('com_ui_ontology_definition')).toHaveValue(
      '响应时间不高于 2 小时',
    );
    expect(screen.queryByText('com_ui_ontology_metric_judged_by')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_standard_metrics' }));

    expect(screen.queryByLabelText('com_ui_ontology_definition')).toBeNull();
    expect(screen.getByText('com_ui_ontology_standard_metrics_hint')).toBeInTheDocument();
    expect(screen.getByText('efficiency')).toBeInTheDocument();
  });

  it('drops the standard from the judgedBy of the metric whose chip is removed', () => {
    const { onChange } = renderStandard();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_standard_metrics' }));

    const chip = screen.getByText('efficiency').closest('span');
    expect(chip).not.toBeNull();
    fireEvent.click(
      within(chip as HTMLElement).getByRole('button', {
        name: 'com_ui_ontology_metric_remove_ref',
      }),
    );

    const updated = parseOntology(onChange.mock.calls[0][0] as string);
    expect(updated.metrics.find((item) => item.name === 'efficiency')?.judgedBy).toEqual([]);
    expect(updated.metrics.find((item) => item.name === 'quality')?.judgedBy).toEqual([]);
  });

  it('flushes the definition into the draft before switching tabs', () => {
    const { onChange } = renderStandard();

    fireEvent.change(screen.getByLabelText('com_ui_ontology_definition'), {
      target: { value: '响应时间不高于 4 小时' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_standard_metrics' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toContain('响应时间不高于 4 小时');
  });
});
