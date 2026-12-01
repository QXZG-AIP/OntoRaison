import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import AliasInput from './AliasInput';
import EntitySidebar from './EntitySidebar';
import { buildEntityGroups, countEntityGroups } from './entities';
import { parseOntology } from './model';

vi.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function Harness({ initial = [], disabled = false }: { initial?: string[]; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <AliasInput label="Aliases" value={value} onChange={setValue} disabled={disabled} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}

const read = () => JSON.parse(screen.getByTestId('value').textContent ?? '[]') as string[];

describe('AliasInput', () => {
  it('adds a tag on Enter and ignores duplicates and blanks', () => {
    render(<Harness initial={['Staff']} />);
    const input = screen.getByLabelText('Aliases');

    fireEvent.change(input, { target: { value: ' Worker ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(read()).toEqual(['Staff', 'Worker']);

    fireEvent.change(input, { target: { value: 'Staff' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(read()).toEqual(['Staff', 'Worker']);
  });

  it('splits pasted lists, commits on blur and removes tags', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Aliases');

    fireEvent.paste(input, { clipboardData: { getData: () => 'HC，人数,Headcount' } });
    expect(read()).toEqual(['HC', '人数', 'Headcount']);

    fireEvent.change(input, { target: { value: 'Extra' } });
    fireEvent.blur(input);
    expect(read()).toEqual(['HC', '人数', 'Headcount', 'Extra']);

    fireEvent.click(screen.getByLabelText('com_ui_ontology_alias_remove 人数'));
    expect(read()).toEqual(['HC', 'Headcount', 'Extra']);

    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(read()).toEqual(['HC', 'Headcount']);
  });

  it('is read-only when disabled', () => {
    render(<Harness initial={['Staff']} disabled />);

    expect(screen.getByText('Staff')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText(/com_ui_ontology_alias_remove/)).toBeNull();
  });
});

describe('EntitySidebar aliases', () => {
  const model = parseOntology(`ontology: workforce
version: "1"
classes:
  Employee:
    aliases: [Staff, Worker, 员工, 雇员]
metrics:
  headcount:
    aliases: [HC]
    facts: [Employee]
`);
  const groups = buildEntityGroups(model);

  it('shows alias tags on class and metric rows, collapsing extras', () => {
    render(
      <EntitySidebar
        ontologies={[]}
        ontologiesLoading={false}
        selectedId={null}
        onSelectOntology={vi.fn()}
        onCreateOntology={vi.fn()}
        onRenameOntology={vi.fn()}
        onDeleteOntology={vi.fn()}
        query=""
        onQueryChange={vi.fn()}
        model={model}
        groups={groups}
        counts={countEntityGroups(groups)}
        selected={null}
        onSelect={vi.fn()}
        canRename={false}
        canDelete={false}
      />,
    );

    const tagGroups = screen.getAllByTestId('entity-aliases');
    expect(tagGroups).toHaveLength(2);
    expect(tagGroups[0].textContent).toBe('StaffWorker员工+1');
    expect(tagGroups[1].textContent).toBe('HC');
  });
});
