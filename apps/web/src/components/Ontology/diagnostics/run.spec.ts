import { describe, expect, it } from 'vitest';
import { runOntologyDiagnostics } from './run';

const sample = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
metrics:
  BadMetric:
    displayName: Bad
    facts: [MissingClass]
`;

describe('runOntologyDiagnostics', () => {
  it('returns metric issues and bubbles severity onto related classes when possible', () => {
    const result = runOntologyDiagnostics(sample);
    expect(result.issues.some((issue) => issue.targetKind === 'metric')).toBe(true);
    expect(result.index.severityForMetric('BadMetric')).toBe('error');
  });
});
