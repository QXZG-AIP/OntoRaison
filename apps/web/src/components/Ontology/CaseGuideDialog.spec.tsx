import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CaseGuideDialog from './CaseGuideDialog';

afterEach(() => vi.restoreAllMocks());

it('shows the case and copies the handoff only on request', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  const writeText = vi.fn().mockResolvedValue(undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

  try {
    render(<CaseGuideDialog onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Assembly workshop' })).toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Prompt for the assistant' });
    expect(prompt.value).toContain('assembly-line-sim');
    expect(prompt.value).toContain('wait for my confirmation');

    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied.'));
    expect(writeText).toHaveBeenCalledWith(prompt.value);
  } finally {
    if (clipboard) {
      Object.defineProperty(navigator, 'clipboard', clipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  }
});
