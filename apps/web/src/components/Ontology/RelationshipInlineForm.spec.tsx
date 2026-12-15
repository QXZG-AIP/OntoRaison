import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from '@librechat/client';
import OntologyInspector from './Inspector';
import { parseOntology } from './model';

vi.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('entity sidebar relationship creation', () => {
  const relationSource = `ontology: factory
version: "1"
displayName: Factory
classes:
  Product:
    displayName: Product
  Category:
    displayName: Category
`;

  afterEach(() => vi.unstubAllGlobals());

  function renderProduct() {
    // cmdk measures the popover list, which jsdom does not implement.
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const relationModel = parseOntology(relationSource);
    const product = relationModel.classes.find((item) => item.name === 'Product');
    if (!product) {
      throw new Error('Product class missing from fixture');
    }
    const onChange = vi.fn();
    render(
      <ToastProvider>
        <OntologyInspector
          selection={{ kind: 'class', value: product }}
          model={relationModel}
          source={relationSource}
          onChange={onChange}
          onSelectTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_relationship_section' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_add_relationship' }));
    return onChange;
  }

  it('edits a new relationship inside the sidebar instead of a dialog', () => {
    const onChange = renderProduct();

    // The form is part of the sidebar; no modal dialog is opened.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'com_ui_ontology_relationship_create' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/com_ui_ontology_internal_name/), {
      target: { value: 'hasCategory' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_ontology_display_name'), {
      target: { value: 'has category' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_to' }));
    fireEvent.click(screen.getByRole('option', { name: 'Category' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'com_ui_ontology_cardinality' }), {
      target: { value: 'many-to-one' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const [nextSource, nextTarget] = onChange.mock.calls[0];
    expect(nextSource).toContain('hasCategory');
    expect(nextSource).toContain('from: Product');
    expect(nextSource).toContain('to: Category');
    expect(nextSource).toContain('cardinality');
    expect(nextTarget).toEqual({ kind: 'class', name: 'Product' });
    expect(screen.queryByRole('form', { name: 'com_ui_ontology_relationship_create' })).not.toBeInTheDocument();
  });

  it('discards the draft when cancelled', () => {
    const onChange = renderProduct();

    fireEvent.change(screen.getByLabelText(/com_ui_ontology_internal_name/), {
      target: { value: 'hasCategory' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_cancel' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('form', { name: 'com_ui_ontology_relationship_create' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_ontology_add_relationship' })).toBeInTheDocument();
  });

  it('requires an internal name before saving', () => {
    const onChange = renderProduct();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_canvas_add' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_ontology_name_required');
  });
});
