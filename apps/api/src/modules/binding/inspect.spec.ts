import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inspectBindingForOntology } from './service.js';

vi.mock('../datasource/service.js', () => ({
  loadDatasourceConfigByName: vi.fn(async () => ({ name: 'hr' })),
}));

vi.mock('../datasource/drivers.js', () => ({
  listTableColumns: vi.fn(async (_config: unknown, table: string) => (
    table === 'employees'
      ? [
          { name: 'id', type: 'integer' },
          { name: 'organization_id', type: 'integer' },
          { name: 'job_title', type: 'varchar' },
        ]
      : [{ name: 'id', type: 'integer' }]
  )),
}));

const ontology = `
relationships:
  worksFor:
    from: Employee
    to: Organization
    properties:
      since: { type: date, required: true }
      role: { type: string }
`;

const binding = `
datasources:
  hr: { connection: hr }
relationshipBindings:
  worksFor:
    source: { class: Employee, datasource: hr.tables.employees, keys: [id], joinOn: [organization_id] }
    target: { class: Organization, datasource: hr.tables.organizations, keys: [id] }
    props:
      datasource: hr.tables.employees
      mappings: { role: job_title }
`;

describe('inspectBindingForOntology', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('puts the missing binding key in errors and B31 in warnings', async () => {
    const result = await inspectBindingForOntology(binding, 'workforce', ontology);
    expect(result.validation.errors).toContainEqual(expect.objectContaining({
      code: 'BINDING_SCHEMA',
      level: 'error',
      message: 'binding is required.',
    }));
    expect(result.validation.warnings).toContainEqual(expect.objectContaining({
      code: 'B31',
      level: 'warning',
    }));
    expect(result.validation.errors.some((issue) => issue.code === 'B31')).toBe(false);
  });
});
