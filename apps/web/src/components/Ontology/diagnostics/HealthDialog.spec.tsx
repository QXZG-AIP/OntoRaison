import { fireEvent, render, screen } from '@testing-library/react';
import en from '~/locales/en/translation.json';
import HealthDialog from './HealthDialog';
import type { HealthItem } from './health';

it('exposes the affected objects as buttons and passes their precise targets to navigation', () => {
  const missing: HealthItem = { domain: 'bindingCoverage', id: 'binding:class:Line', target: 'Line' };
  const metric: HealthItem = { domain: 'metricCompleteness', id: 'metric:unjudged:output', target: 'output' };
  const onNavigate = vi.fn();
  render(<HealthDialog
    report={{ items: [missing, metric], score: 40, issues: [] }}
    onClose={vi.fn()}
    onNavigate={onNavigate}
  />);
  expect(screen.getByRole('region', { name: en.com_ui_ontology_health_title })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Line' }));
  fireEvent.click(screen.getByRole('button', { name: 'output' }));
  expect(onNavigate.mock.calls).toEqual([[missing], [metric]]);
});
