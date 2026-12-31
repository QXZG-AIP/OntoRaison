import { describe, expect, it } from 'vitest';
import { parseOntology } from '../model';
import { buildDomains, domainGroupId, domainIndividualNames, domainMemberCount, labeledClassNames, labeledRelationshipNames } from './index';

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

  it('aggregates labeled individuals and resolves domain visibility by own label or owning class', () => {
    const model = parseOntology(`ontology: workforce
version: 0.10.0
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
individuals:
  alice:
    displayName: Alice
    type: Employee
    labels: [Staff]
  bob:
    displayName: Bob
    type: Store
  stray:
    displayName: Stray
    type: Bare
`);

    const staff = buildDomains(model).find((domain) => domain.name === 'Staff')!;
    expect(staff.individualNames).toEqual(['alice']);

    // Visible when the individual's own label matches, or its owning class carries the label.
    expect(domainIndividualNames(model, 'Staff')).toEqual(['alice', 'bob']);
    expect(domainIndividualNames(model, 'Reporting')).toEqual(['alice']);
    // Neither the individual nor its owning class is labeled: invisible in every domain.
    for (const domain of buildDomains(model)) {
      expect(domain.individualNames).not.toContain('stray');
      expect(domainIndividualNames(model, domain.name)).not.toContain('stray');
    }
  });

  it('counts individuals as domain members', () => {
    const model = parseOntology(`ontology: o
version: 0.10.0
displayName: O
classes:
  A:
    displayName: A
    labels: [Ops]
relationships:
  r:
    displayName: R
    from: A
    to: A
    labels: [Ops]
individuals:
  i:
    displayName: I
    type: A
    labels: [Ops]
`);
    const domain = buildDomains(model).find((entry) => entry.name === 'Ops')!;
    expect(domainMemberCount(domain)).toBe(3);
  });
});
