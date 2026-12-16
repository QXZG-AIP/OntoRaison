import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import en from '~/locales/en/translation.json';
import type { TOntologyVersionDiff } from 'librechat-data-provider';
import VersionDiffDialog from './VersionDiffDialog';

vi.mock('@monaco-editor/react', () => ({
  DiffEditor: ({ original, modified }: { original: string; modified: string }) => (
    <div data-testid="diff">{`${original}||${modified}`}</div>
  ),
}));

function diff(over: Partial<TOntologyVersionDiff> = {}): TOntologyVersionDiff {
  return {
    version: { versionNumber: 3, changeDescription: 'add site', createdAt: '2026-12-10T08:00:00.000Z' },
    against: { versionNumber: 2, createdAt: '2026-12-09T08:00:00.000Z' },
    ontology: { version: 'ontology: plant\nsite: x\n', against: 'ontology: plant\n' },
    binding: { version: 'binding: v3\n', against: 'binding: v2\n' },
    ...over,
  };
}

describe('VersionDiffDialog', () => {
  it('renders the older side as original and the picked version as modified', () => {
    render(<VersionDiffDialog open diff={diff()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // The older side is `original`, the picked one `modified` (site only exists in v3).
    const text = screen.getByTestId('diff').textContent?.replace(/\s+/g, '') ?? '';
    expect(text).toBe('ontology:plant||ontology:plantsite:x');
    expect(screen.getByRole('tab', { name: 'aol.yaml' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'binding.yaml' })).toBeInTheDocument();
  });

  it('switches to the binding snapshot', () => {
    render(<VersionDiffDialog open diff={diff()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: 'binding.yaml' }));
    // `original` is the older side, `modified` the picked one.
    expect(screen.getByTestId('diff').textContent?.replace(/\s+/g, '')).toBe('binding:v2||binding:v3');
  });

  it('reports an unchanged side instead of rendering an empty editor', () => {
    render(<VersionDiffDialog open diff={diff({ ontology: { version: 'same\n', against: 'same\n' } })} onClose={vi.fn()} />);
    expect(screen.queryByTestId('diff')).not.toBeInTheDocument();
    expect(screen.getByText(en.com_ui_ontology_diff_no_changes)).toBeInTheDocument();
  });

  it('says a version was published without a binding', () => {
    render(<VersionDiffDialog open diff={diff({ binding: { version: 'binding: v3\n', against: '' } })} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: 'binding.yaml' }));
    expect(screen.queryByTestId('diff')).not.toBeInTheDocument();
    expect(screen.getByText(en.com_ui_ontology_diff_binding_missing)).toBeInTheDocument();
  });

  it('closes on request', () => {
    const onClose = vi.fn();
    render(<VersionDiffDialog open diff={diff()} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_diff_close }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});