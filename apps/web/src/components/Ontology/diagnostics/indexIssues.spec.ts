import { describe, expect, it } from 'vitest';
import { parseOntology } from '../model';
import { buildDiagnosticsIndex, isInlineClassTabIssue } from './indexIssues';
import type { LocatedIssue } from './types';

const model = parseOntology(`ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
  Customer:
    displayName: Customer
    properties:
      region:
        type: string
  TimeBucket:
    displayName: Time bucket
    properties:
      at:
        type: date
metrics:
  Revenue:
    displayName: Revenue
    facts: [Order]
    dimensions: [Customer.region]
  TimeRevenue:
    displayName: Time revenue
    facts: [Order]
    timeDimensions: [TimeBucket.at]
`);

describe('buildDiagnosticsIndex', () => {
  it('bubbles metric errors to fact and dimension classes', () => {
    const issues: LocatedIssue[] = [
      {
        severity: 'error',
        targetKind: 'metric',
        targetName: 'Revenue',
        classTab: 'metrics',
        message: 'bad',
      },
    ];
    const index = buildDiagnosticsIndex(issues, model);
    expect(index.severityForMetric('Revenue')).toBe('error');
    expect(index.severityForClass('Order')).toBe('error');
    expect(index.severityForClass('Customer')).toBe('error');
    expect(index.tabsForClass('Order').metrics).toBe('error');
    expect(index.firstClassTab('Order')).toBe('metrics');
  });

  it('bubbles metric errors to time dimension classes', () => {
    const issues: LocatedIssue[] = [
      {
        severity: 'error',
        targetKind: 'metric',
        targetName: 'TimeRevenue',
        classTab: 'metrics',
        message: 'bad',
      },
    ];
    const index = buildDiagnosticsIndex(issues, model);
    expect(index.severityForClass('TimeBucket')).toBe('error');
    expect(index.tabsForClass('TimeBucket').metrics).toBe('error');
  });

  it('prefers error tabs over warning-only tabs', () => {
    const issues: LocatedIssue[] = [
      {
        severity: 'warning',
        targetKind: 'class',
        targetName: 'Order',
        classTab: 'basic',
        message: 'warn',
      },
      {
        severity: 'error',
        targetKind: 'property',
        targetName: 'region',
        ownerClass: 'Customer',
        classTab: 'properties',
        message: 'err',
      },
      {
        severity: 'warning',
        targetKind: 'class',
        targetName: 'Customer',
        classTab: 'basic',
        message: 'warn2',
      },
    ];
    const index = buildDiagnosticsIndex(issues, model);
    expect(index.firstClassTab('Customer')).toBe('properties');
    expect(index.firstClassTab('Order')).toBe('basic');
  });

  it('keeps ontology orphans out of class severity', () => {
    const issues: LocatedIssue[] = [
      {
        severity: 'error',
        targetKind: 'ontology',
        targetName: '',
        message: 'ontology is required.',
      },
    ];
    const index = buildDiagnosticsIndex(issues, model);
    expect(index.orphans).toHaveLength(1);
    expect(index.severityForClass('Order')).toBeNull();
  });

  it('lists property issues for inline row rendering', () => {
    const issues: LocatedIssue[] = [
      {
        severity: 'error',
        targetKind: 'property',
        targetName: 'name',
        ownerClass: 'Order',
        classTab: 'properties',
        message: 'must be equal to one of the allowed values',
      },
    ];
    const index = buildDiagnosticsIndex(issues, model);
    expect(index.issuesForProperty('Order', 'name')).toHaveLength(1);
    expect(isInlineClassTabIssue(issues[0], 'Order', 'properties')).toBe(true);
    expect(isInlineClassTabIssue(issues[0], 'Order', 'basic')).toBe(false);
  });

  it('records individual severity and bubbles it to the type class', () => {
    const individualModel = parseOntology(`ontology: demo
version: "1"
displayName: Demo
classes:
  OrderStatus:
    displayName: Order status
individuals:
  Pending:
    type: OrderStatus
`);
    const issues: LocatedIssue[] = [
      {
        severity: 'error',
        targetKind: 'individual',
        targetName: 'Pending',
        message: 'bad type',
      },
    ];
    const index = buildDiagnosticsIndex(issues, individualModel);
    expect(index.severityForIndividual('Pending')).toBe('error');
    expect(index.severityForClass('OrderStatus')).toBe('error');
  });
});
