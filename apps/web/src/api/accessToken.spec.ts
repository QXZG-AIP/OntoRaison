import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { shouldAttachAccessToken } from './accessToken';

describe('shouldAttachAccessToken', () => {
  it('sends a bearer token on every path when the host supplies one', () => {
    assert.equal(shouldAttachAccessToken('/ontologies', true), true);
    assert.equal(shouldAttachAccessToken('/datasources/abc', true), true);
    assert.equal(shouldAttachAccessToken('/me', true), true);
  });

  it('skips ontology and datasource calls when talking to ontology-api directly', () => {
    assert.equal(shouldAttachAccessToken('/ontologies', false), false);
    assert.equal(shouldAttachAccessToken('/api/datasources', false), false);
    assert.equal(shouldAttachAccessToken('/me', false), true);
  });
});
