import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import en from '~/locales/en/translation.json';
import OntologyConflictDialog from './OntologyConflictDialog';

vi.mock('@monaco-editor/react', () => ({
  DiffEditor: ({ original, modified }: { original: string; modified: string }) => (
    <div data-testid="diff">{`${original}||${modified}`}</div>
  ),
}));

const props = {
  open: true,
  retrySave: false,
  remote: {
    content: 'ontology: remote\n',
    bindingContent: 'binding: remote\n',
    revision: 2,
    bindingRevision: 1,
  },
  local: { content: 'ontology: local\n', bindingContent: 'binding: local\n' },
  onUseRemote: vi.fn(),
  onUseCache: vi.fn(),
};

describe('OntologyConflictDialog', () => {
  it('shows both YAML files and requires a choice', () => {
    render(<OntologyConflictDialog {...props} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'aol.yaml' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'binding.yaml' })).toBeInTheDocument();
    expect(screen.getByTestId('diff')).toHaveTextContent(/ontology: remote\s*\|\|ontology: local/);
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
  });

  it('reports the chosen side', () => {
    render(<OntologyConflictDialog {...props} />);
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_remote }));
    expect(props.onUseRemote).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_cache }));
    expect(props.onUseCache).toHaveBeenCalledTimes(1);
  });

  it('labels an unchanged file', () => {
    render(
      <OntologyConflictDialog
        {...props}
        local={{ content: props.remote.content, bindingContent: props.remote.bindingContent }}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'aol.yaml' }));
    expect(screen.getByText(en.com_ui_ontology_conflict_no_changes)).toBeInTheDocument();
  });

  it('ignores formatting-only differences in aol.yaml', () => {
    const remoteContent =
      'ontology: sample\nversion: 1.0.0\nclasses:\n  Thing:\n    properties:\n      id: { type: string, required: true }\n';
    const localContent =
      'ontology: sample\nversion: 1.0.0\nclasses:\n  Thing:\n    properties:\n      id:\n        type: string\n        required: true\n';
    render(
      <OntologyConflictDialog
        {...props}
        remote={{ ...props.remote, content: remoteContent }}
        local={{ ...props.local, content: localContent }}
      />,
    );
    expect(screen.getByText(en.com_ui_ontology_conflict_no_changes)).toBeInTheDocument();
  });

  it('labels remote and browser-cache sides above the diff', () => {
    render(<OntologyConflictDialog {...props} />);
    expect(screen.getByText(en.com_ui_ontology_conflict_side_remote)).toBeInTheDocument();
    expect(screen.getByText(en.com_ui_ontology_conflict_side_cache)).toBeInTheDocument();
  });

  it('ignores formatting-only differences in binding.yaml', () => {
    const compact =
      'binding: demo\nboundOntology: plant\nboundOntologyVersion: "1.0.0"\n' +
      'relationshipBindings: {old: {target: {keys: [site_code], joinOn: [site_code]}}}\n';
    const block =
      'binding: demo\nboundOntology: plant\nboundOntologyVersion: "1.0.0"\n' +
      'relationshipBindings:\n  old:\n    target:\n      keys:\n        - site_code\n      joinOn:\n        - site_code\n';
    render(
      <OntologyConflictDialog
        {...props}
        remote={{ ...props.remote, bindingContent: compact }}
        local={{ ...props.local, bindingContent: block }}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'binding.yaml' }));
    expect(screen.getByText(en.com_ui_ontology_conflict_no_changes)).toBeInTheDocument();
    expect(screen.getByText(en.com_ui_ontology_conflict_side_remote)).toBeInTheDocument();
    expect(screen.getByText(en.com_ui_ontology_conflict_side_cache)).toBeInTheDocument();
  });
});
