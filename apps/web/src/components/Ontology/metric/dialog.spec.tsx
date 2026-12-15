import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { parseOntology } from '../model';
import { MetricDialog } from './dialog';

const model = parseOntology(`ontology: workforce
version: "1"
classes:
  Employee: {}
metrics:
  headcount:
    displayName: Headcount
    aliases: [HC]
    description: Employees
    guidance: Count employees
    facts: [Employee]
`);
const metric = model.metrics[0];

function renderDialog(isNew: boolean) {
  const onSave = vi.fn();
  render(
    <MetricDialog
      open
      isNew={isNew}
      metric={metric}
      model={model}
      error=""
      onClose={vi.fn()}
      onSave={onSave}
    />,
  );
  return onSave;
}

describe('MetricDialog aliases', () => {
  it('shows existing aliases and saves edits', () => {
    const onSave = renderDialog(false);
    expect(screen.getByText('HC')).toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: 'Aliases' });
    fireEvent.change(input, { target: { value: 'Head count' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'headcount', aliases: ['HC', 'Head count'] }),
    );
  });

  it('starts a new metric with no aliases', () => {
    const onSave = renderDialog(true);
    expect(screen.queryByText('HC')).not.toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: 'Aliases' });
    fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), {
      target: { value: 'newMetric' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: 'New metric' },
    });
    fireEvent.change(input, { target: { value: 'NM' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'newMetric', aliases: ['NM'] }),
    );
  });
});

describe('MetricDialog mentions', () => {
  it('offers mention autocomplete on guidance', () => {
    renderDialog(false);
    const guidance = screen.getByRole('textbox', { name: 'Guidance' });
    fireEvent.change(guidance, { target: { value: '@' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });
});
