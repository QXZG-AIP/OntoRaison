import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@librechat/client';
import OntologyInspector from './Inspector';
import type { GraphSelection } from './Inspector';
import { buildConfirmationIndex } from './confirmations';
import type { TOntologyConfirmation } from '@ontology/shared';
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

const propertySource = `ontology: factory
version: "1"
displayName: Factory
classes:
  Product:
    displayName: Product
    description: A product
    properties:
      sku:
        datatype: string
        description: 商品的 SKU
`;
const propertyModel = parseOntology(propertySource);
const propertySelection: GraphSelection = { kind: 'class', value: propertyModel.classes[0] };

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

describe('OntologyInspector individual panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubPickerLayout() {
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  }

  const individualSource = `ontology: factory
version: "1"
displayName: Factory
classes:
  OrderStatus:
    displayName: Order status
    properties:
      code:
        datatype: string
      sortOrder:
        type: number
  Shipment:
    displayName: Shipment
individuals:
  Pending:
    type: OrderStatus
    displayName: Pending
    description: Waiting
    aliases: [Wait]
    labels: [ops]
    properties:
      code: pending
  Shipped:
    type: OrderStatus
    displayName: Shipped
    properties:
      code: shipped
`;

  function renderIndividual(
    options: { bindingContent?: string; individualName?: string } = {},
  ) {
    const onChange = vi.fn();
    const individualModel = parseOntology(individualSource);
    const individualName = options.individualName ?? 'Pending';
    const selection: GraphSelection = {
      kind: 'individual',
      value: individualModel.individuals.find((item) => item.name === individualName)!,
    };
    render(
      <ToastProvider>
        <OntologyInspector
          selection={selection}
          model={individualModel}
          source={individualSource}
          bindingContent={options.bindingContent}
          onChange={onChange}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </ToastProvider>,
    );
    return onChange;
  }

  it('shows the type class and property values of the selected individual', () => {
    renderIndividual();

    expect(screen.getByLabelText('com_ui_ontology_individual_type')).toHaveTextContent('OrderStatus');
    expect(screen.getByLabelText('code')).toHaveValue('pending');
    expect(screen.getByLabelText('com_ui_ontology_display_name')).toHaveValue('Pending');
    expect(screen.getByLabelText('com_ui_description')).toHaveValue('Waiting');
    expect(screen.getByLabelText('com_ui_ontology_aliases')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_ontology_labels')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_delete' })).toBeInTheDocument();
  });

  it('writes a type change into the draft YAML', async () => {
    stubPickerLayout();
    const onChange = renderIndividual();

    fireEvent.click(screen.getByLabelText('com_ui_ontology_individual_type'));
    fireEvent.click(await screen.findByText('Shipment'));

    expect(onChange).toHaveBeenCalled();
    expect(parseOntology(onChange.mock.calls.at(-1)?.[0] as string).individuals[0]?.typeRef).toBe(
      'Shipment',
    );
  });

  it('writes a property value change into the draft YAML', () => {
    const onChange = renderIndividual();
    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'wait' } });

    const updated = parseOntology(onChange.mock.calls.at(-1)?.[0] as string);
    expect(updated.individuals[0]?.properties).toEqual({ code: 'wait' });
  });

  it('keeps the decimal point while typing a numeric property value', () => {
    const onChange = renderIndividual();
    const field = screen.getByLabelText('sortOrder') as HTMLInputElement;
    for (const key of ['1', '.', '5']) {
      fireEvent.change(field, { target: { value: field.value + key } });
    }

    const updated = parseOntology(onChange.mock.calls.at(-1)?.[0] as string);
    expect(updated.individuals[0]?.properties.sortOrder).toBe(1.5);
  });

  const valueMapBinding = `
relationshipBindings:
  categorized:
    source:
      class: Shipment
      datasource: warehouse.tables.shipments
      keys: [id]
      joinOn: [status]
    target:
      class: OrderStatus
      datasource: warehouse.tables.shipments
      keys: [status]
      toValueMap:
        pending: Pending
`;
  const pendingValueMapPath =
    'relationshipBindings.categorized.target.toValueMap.pending=Pending';

  it('shows value-map paths that name the selected individual', () => {
    renderIndividual({ bindingContent: valueMapBinding });

    expect(screen.getByText(pendingValueMapPath)).toBeInTheDocument();
  });

  it('does not show a value-map path that names a different individual', () => {
    renderIndividual({ bindingContent: valueMapBinding, individualName: 'Shipped' });

    expect(screen.queryByText(pendingValueMapPath)).toBeNull();
  });
});

const WORTH = { uncertainty: 0.5, impactVisibility: 0.5, reuse: 0.5, tier: 'high' as const };

function confirmationUnit(
  status: TOntologyConfirmation['status'],
  anchor: TOntologyConfirmation['anchor'] = { kind: 'class', ref: 'Product' },
): TOntologyConfirmation {
  const { ref } = anchor;
  const suffix = anchor.item ? `:${anchor.item}` : '';
  return {
    id: `unit:${anchor.kind}:${ref}${suffix}:${status}`,
    ontologyId: 'ontology-1',
    unitId: `${anchor.kind}:${ref}${suffix}`,
    statement: `${ref} 的含义`,
    impact: '',
    fingerprint: `${anchor.kind}:${ref}${suffix}`,
    anchor,
    status,
    confirmedAt: status === 'confirmed' ? '2026-12-01T00:00:00.000Z' : null,
    orphanedAt: null,
    worth: WORTH,
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as TOntologyConfirmation;
}

describe('OntologyInspector caliber confirmation control', () => {
  function renderWithConfirmation(
    status: TOntologyConfirmation['status'],
    onToggleConfirmation = vi.fn(),
  ) {
    const unit = confirmationUnit(status);
    render(
      <ToastProvider>
        <OntologyInspector
          selection={productSelection}
          model={model}
          source={source}
          onChange={vi.fn()}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
          confirmationIndex={buildConfirmationIndex([unit], null)}
          showConfirmations
          onToggleConfirmation={onToggleConfirmation}
        />
      </ToastProvider>,
    );
    return onToggleConfirmation;
  }

  it('shows the pending caliber on a toggle button', () => {
    const onToggle = renderWithConfirmation('inferred');
    const toggle = screen.getByTestId('confirmation-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute('aria-label', 'com_ui_ontology_confirmation_status_pending');

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['class:Product'], true);
  });

  it('shows the confirmed caliber on a toggle button', () => {
    const onToggle = renderWithConfirmation('confirmed');
    const toggle = screen.getByTestId('confirmation-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveAttribute('aria-label', 'com_ui_ontology_confirmation_status_confirmed');

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['class:Product'], false);
  });

  function renderWithJump(
    units: TOntologyConfirmation[],
    selection: GraphSelection = productSelection,
    modelOverride = model,
    sourceOverride = source,
  ) {
    const onSelectTarget = vi.fn();
    const confirmed = units.filter((unit) => unit.status === 'confirmed').length;
    render(
      <ToastProvider>
        <OntologyInspector
          selection={selection}
          model={modelOverride}
          source={sourceOverride}
          onChange={vi.fn()}
          onSelectTarget={onSelectTarget}
          onClose={vi.fn()}
          confirmationProgress={{
            total: units.length,
            confirmed,
            pending: units.length - confirmed,
          }}
          confirmationIndex={buildConfirmationIndex(units, null)}
          showConfirmations
          onToggleConfirmation={vi.fn()}
        />
      </ToastProvider>,
    );
    return onSelectTarget;
  }

  it('highlights the pending description field when the progress ring is clicked', () => {
    renderWithJump([confirmationUnit('inferred')]);
    expect(document.querySelector('[data-confirmation-highlight="description"]')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmation-ring-jump'));
    expect(document.querySelector('[data-confirmation-highlight="description"]')).not.toBeNull();
  });

  it('enters the pending child object detail when the ring is clicked', () => {
    const onSelectTarget = renderWithJump(
      [
        confirmationUnit('inferred', {
          kind: 'class',
          ref: 'Product',
          item: 'sku',
          itemKind: 'property',
        }),
      ],
      propertySelection,
      propertyModel,
      propertySource,
    );

    fireEvent.click(screen.getByTestId('confirmation-ring-jump'));
    expect(onSelectTarget).toHaveBeenCalledWith({ kind: 'property', owner: 'Product', name: 'sku' });
  });

  it('shows the verification mark on property rows when confirmations are shown', () => {
    renderWithJump(
      [
        confirmationUnit('inferred', {
          kind: 'class',
          ref: 'Product',
          item: 'sku',
          itemKind: 'property',
        }),
      ],
      propertySelection,
      propertyModel,
      propertySource,
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_property_section' }));
    expect(screen.getByTestId('confirmation-mark-pending')).toBeInTheDocument();
  });

  const expandedSource = `ontology: factory
version: "1"
displayName: Factory
classes:
  Line:
    displayName: 生产线
    description: 生产线
    properties:
      startedAt:
        type: date
    functions:
      run:
        displayName: 执行
        description: 执行说明
        definition: 执行定义
metrics:
  efficiency:
    displayName: 效率
    description: 产出除以计划产出
    guidance: 产出除以计划产出
    dimensions: [Line]
    timeDimensions: [Line.startedAt]
`;
  const expandedModel = parseOntology(expandedSource);
  const metricSelection: GraphSelection = {
    kind: 'metric',
    value: expandedModel.metrics.find((item) => item.name === 'efficiency')!,
  };
  const functionSelection: GraphSelection = {
    kind: 'function',
    value: expandedModel.functions.find((item) => item.name === 'run')!,
  };

  function renderWithFieldConfirmation(
    selection: GraphSelection,
    unit: TOntologyConfirmation,
    onToggleConfirmation = vi.fn(),
  ) {
    render(
      <ToastProvider>
        <OntologyInspector
          selection={selection}
          model={expandedModel}
          source={expandedSource}
          onChange={vi.fn()}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
          confirmationIndex={buildConfirmationIndex([unit], null)}
          showConfirmations
          onToggleConfirmation={onToggleConfirmation}
        />
      </ToastProvider>,
    );
    return onToggleConfirmation;
  }

  it('toggles the metric guidance caliber from the field beside it', () => {
    const onToggle = renderWithFieldConfirmation(
      metricSelection,
      confirmationUnit('inferred', { kind: 'metric', ref: 'efficiency', field: 'guidance' }),
    );

    const toggle = screen.getByTestId('confirmation-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['metric:efficiency'], true);
  });

  it('toggles the metric dimensions caliber on the dimensions tab', () => {
    const onToggle = renderWithFieldConfirmation(
      metricSelection,
      confirmationUnit('inferred', { kind: 'metric', ref: 'efficiency', field: 'dimensions' }),
    );

    expect(screen.queryByTestId('confirmation-toggle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_metric_dimensions' }));

    const toggle = screen.getByTestId('confirmation-toggle');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['metric:efficiency'], true);
  });

  it('toggles the metric timeDimensions caliber on the timeDimensions tab', () => {
    const onToggle = renderWithFieldConfirmation(
      metricSelection,
      confirmationUnit('inferred', {
        kind: 'metric',
        ref: 'efficiency',
        field: 'timeDimensions',
      }),
    );

    expect(screen.queryByTestId('confirmation-toggle')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_ontology_metric_time_dimensions' }),
    );

    const toggle = screen.getByTestId('confirmation-toggle');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['metric:efficiency'], true);
  });

  it('jumps to and highlights the metric timeDimensions field when the ring is clicked', () => {
    renderWithJump(
      [
        confirmationUnit('inferred', {
          kind: 'metric',
          ref: 'efficiency',
          field: 'timeDimensions',
        }),
      ],
      metricSelection,
      expandedModel,
      expandedSource,
    );
    expect(document.querySelector('[data-confirmation-highlight="timeDimensions"]')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmation-ring-jump'));
    expect(
      document.querySelector('[data-confirmation-highlight="timeDimensions"]'),
    ).not.toBeNull();
  });

  it('toggles the function definition caliber from the field beside it', () => {
    const onToggle = renderWithFieldConfirmation(
      functionSelection,
      confirmationUnit('inferred', {
        kind: 'class',
        ref: 'Line',
        item: 'run',
        itemKind: 'function',
        field: 'definition',
      }),
    );

    const toggle = screen.getByTestId('confirmation-toggle');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(['class:Line:run'], true);
  });

  it('jumps to and highlights the metric dimensions field when the ring is clicked', () => {
    renderWithJump(
      [confirmationUnit('inferred', { kind: 'metric', ref: 'efficiency', field: 'dimensions' })],
      metricSelection,
      expandedModel,
      expandedSource,
    );
    expect(document.querySelector('[data-confirmation-highlight="dimensions"]')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmation-ring-jump'));
    expect(document.querySelector('[data-confirmation-highlight="dimensions"]')).not.toBeNull();
  });

  it('highlights the function definition field when the ring is clicked', () => {
    renderWithJump(
      [
        confirmationUnit('inferred', {
          kind: 'class',
          ref: 'Line',
          item: 'run',
          itemKind: 'function',
          field: 'definition',
        }),
      ],
      functionSelection,
      expandedModel,
      expandedSource,
    );
    expect(document.querySelector('[data-confirmation-highlight="definition"]')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmation-ring-jump'));
    expect(document.querySelector('[data-confirmation-highlight="definition"]')).not.toBeNull();
  });
});

