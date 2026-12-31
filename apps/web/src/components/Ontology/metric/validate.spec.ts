import { parseOntology } from '../model';
import { metricIssues } from './validate';

describe('metricIssues', () => {
  it('flags leftover class-level metrics', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
    metrics:
      throughput:
        displayName: T
        description: T
        guidance: T
`),
    );
    expect(issues.some((issue) => issue.code === 'legacy')).toBe(true);
  });

  it('enforces R10, R53 and R58 on a top-level metric', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
metrics:
  Line:
    displayName: Collision
    description: Collision
    guidance: How
    facts: [Missing]
    judgedBy: [ghost]
`),
    );
    const codes = issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['nameConflict', 'factUndefined', 'standardUndefined']));
  });

  it('counts an individual name in the shared term namespace', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
individuals:
  Line:
    type: Line
`),
    );
    expect(issues.some((issue) => issue.code === 'nameConflict')).toBe(true);
  });
});
