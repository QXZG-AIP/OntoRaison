import { describe, expect, it } from 'vitest';
import { createBindingHandlers } from './handlers.js';

describe('binding handlers', () => {
  it('does not expose a validate-only handler', () => {
    const handlers = createBindingHandlers();
    expect(handlers).not.toHaveProperty('validate');
    expect(Object.keys(handlers).sort()).toEqual(['create', 'fromDatasource', 'list', 'remove', 'update']);
  });
});
