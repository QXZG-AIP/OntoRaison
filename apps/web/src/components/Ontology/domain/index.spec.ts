import { describe, expect, it } from 'vitest';
import { parseOntology } from '../model';
import { buildDomains, domainGroupId, labeledClassNames, labeledRelationshipNames } from './index';

describe('domain aggregation', () => {
  it('aggregates labels from all four term kinds and sorts by name', () => {
    const model = parseOntology(`ontology: workforce
version: 0.9.0
displayName: Workforce
classes:
  Employee:
    displayName: Employee
    labels: [Staff, Reporting]
  Store:
    displayName: Store
    labels: [Staff]
  Bare:
    displayName: Bare
relationships:
  worksAt:
    displayName: Works at
    from: Employee
    to: Store
    labels: [Staff]
metrics:
  headcount:
    displayName: Headcount
    description: Headcount
    guidance: Count
    facts: [Employee]
    labels: [Reporting]
standards:
  accuracy:
    displayName: Accuracy
    description: Accurate
    definition: Accurate
    labels: [Reporting]
`);

    const domains = buildDomains(model);
    expect(domains.map((domain) => domain.name)).toEqual(['Reporting', 'Staff']);

    const staff = domains.find((domain) => domain.name === 'Staff')!;
    expect(staff.classNames).toEqual(['Employee', 'Store']);
    expect(staff.relationshipNames).toEqual(['worksAt']);

    const reporting = domains.find((domain) => domain.name === 'Reporting')!;
    expect(reporting.classNames).toEqual(['Employee']);
    expect(reporting.metricNames).toEqual(['headcount']);
    expect(reporting.standardNames).toEqual(['accuracy']);

    // No-label terms never enter a domain.
    expect(labeledClassNames(model)).toEqual(['Employee', 'Store']);
    expect(labeledRelationshipNames(model)).toEqual(['worksAt']);
  });

  it('treats labels verbatim (no casing or whitespace folding)', () => {
    const model = parseOntology(`ontology: o
version: 0.9.0
displayName: O
classes:
  A:
    displayName: A
    labels: [Staff, staff, ' Staff ']
`);
    const names = buildDomains(model).map((domain) => domain.name);
    expect(names).toHaveLength(3);
    expect(new Set(names)).toEqual(new Set(['Staff', 'staff', ' Staff ']));
  });

  it('produces a domain-prefixed group id distinct from product view ids', () => {
    expect(domainGroupId('员工')).toBe(`domain:${encodeURIComponent('员工')}`);
  });
});
