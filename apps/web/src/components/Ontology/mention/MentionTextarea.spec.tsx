import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { parseOntology } from '../model';
import { MentionTextarea } from './MentionTextarea';

const model = parseOntology(`ontology: demo
version: "1"
classes:
  ProjectOwner:
    displayName: 项目负责人
    properties:
      name: { type: string }
metrics:
  headcount:
    displayName: 人数
    description: d
    guidance: g
    facts: [ProjectOwner]
`);

function Harness({
  initial = '',
  onChangeSpy,
}: {
  initial?: string;
  onChangeSpy?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <MentionTextarea
      label="Guidance"
      value={value}
      onChange={(next) => {
        onChangeSpy?.(next);
        setValue(next);
      }}
      model={model}
      rows={4}
    />
  );
}

describe('MentionTextarea', () => {
  it('opens the list on @ and inserts a quoted property on select', () => {
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const box = screen.getByRole('textbox', { name: 'Guidance' });
    fireEvent.change(box, { target: { value: '@name' } });
    expect(onChangeSpy).toHaveBeenCalledWith('@name');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /项目负责人:name/i }));
    expect(onChangeSpy).toHaveBeenCalledWith(expect.stringContaining('"项目负责人:name"'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('keeps @query text when Escape closes the list', () => {
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const box = screen.getByRole('textbox', { name: 'Guidance' });
    fireEvent.change(box, { target: { value: '@x' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const callsBeforeEscape = onChangeSpy.mock.calls.length;
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(onChangeSpy.mock.calls.length).toBe(callsBeforeEscape);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveValue('@x');
  });
});
