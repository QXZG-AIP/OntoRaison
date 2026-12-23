import { describe, expect, it } from 'vitest';
import { buildReverseDraft } from './reverse.js';

const schema = [
  {
    name: 'purchase_orders',
    columns: [
      { name: 'billno', type: 'varchar', primary: true },
      { name: 'org_name', type: 'varchar' },
      { name: 'quantity', type: 'int' },
      { name: 'total_amount', type: 'decimal' },
      { name: 'order_date', type: 'date' },
      { name: 'updated_at', type: 'datetime' },
      { name: 'is_urgent', type: 'bool' },
    ],
  },
  {
    name: 'suppliers',
    columns: [
      { name: 'supplier_code', type: 'varchar', primary: true },
      { name: 'name', type: 'text' },
    ],
  },
  { name: 'logs_only', columns: [] },
];

describe('buildReverseDraft', () => {
  it('maps every table with usable columns to a class and binding entry', () => {
    const draft = buildReverseDraft({
      schema,
      datasource: 'erp_prod',
      datasourceType: 'postgresql',
    });

    expect(draft.coverage.tables).toBe(3);
    expect(draft.coverage.matched).toBe(2);
    expect(draft.coverage.unmatchedTables).toEqual(['logs_only']);
    expect(draft.ontology.content).toContain('PurchaseOrders');
    expect(draft.ontology.content).toContain('Suppliers');
  });

  it('types the columns through the shared family mapping', () => {
    const draft = buildReverseDraft({
      schema,
      datasource: 'erp_prod',
      datasourceType: 'postgresql',
    });
    expect(draft.ontology.content).toContain('integer');
    expect(draft.ontology.content).toContain('number');
    expect(draft.ontology.content).toContain('date');
    expect(draft.ontology.content).toContain('datetime');
    expect(draft.ontology.content).toContain('boolean');
  });

  it('binds primary keys and marks them required', () => {
    const draft = buildReverseDraft({
      schema,
      datasource: 'erp_prod',
      datasourceType: 'postgresql',
    });
    expect(draft.binding.content).toContain('billno');
    expect(draft.binding.content).toContain('erp_prod');
    expect(draft.ontology.content).toContain('required: true');
  });

  it('declares every generated name as pending confirmation', () => {
    const draft = buildReverseDraft({
      schema,
      datasource: 'erp_prod',
      datasourceType: 'postgresql',
    });
    expect(draft.ontology.content).toContain('pending confirmation');
  });

  it('reports ambiguity instead of guessing between colliding names', () => {
    const colliding = [
      { name: 'Orders', columns: [{ name: 'id', type: 'int', primary: true }] },
      { name: 'orders', columns: [{ name: 'id', type: 'int', primary: true }] },
    ];
    const draft = buildReverseDraft({
      schema: colliding,
      datasource: 'erp',
      datasourceType: 'mysql',
    });
    expect(draft.coverage.ambiguousClasses).toEqual(['Orders', 'orders']);
    expect(draft.coverage.matched).toBe(0);
    expect(draft.warnings.join('; ')).toContain('normalize to the same name');
  });

  it('produces a structurally valid document the validator accepts', async () => {
    const draft = buildReverseDraft({
      schema,
      datasource: 'erp_prod',
      datasourceType: 'postgresql',
    });
    // The full validator is a workspace dependency of the API build.
    const { parseAolContent, validateContent } = await import('@ontology/aol-validator');
    const parsed = parseAolContent(draft.ontology.content);
    expect(parsed.classes['PurchaseOrders']).toBeTruthy();
    const report = validateContent(draft.ontology.content);
    expect(report.errorCount).toBe(0);
  });
  it('keeps schema metadata for keyless tables without inventing a class binding', async () => {
    const candidate = buildReverseDraft({
      schema: [{ name: 'events', columns: [{ name: 'channel', type: 'varchar' }] }],
      datasource: 'csv_events',
      datasourceType: 'sqlite',
    });
    expect(candidate.ontology.content).toContain('Events:');
    expect(candidate.binding.content).toContain('events:');
    expect(candidate.binding.content).not.toMatch(/primary:|classBindings:/);
    expect(candidate.warnings.join(' ')).toMatch(/primary keys.*events/);
    const { validatePairContent } = await import('@ontology/aol-validator');
    expect(validatePairContent(candidate.ontology.content, candidate.binding.content).errorCount).toBe(0);
  });

});