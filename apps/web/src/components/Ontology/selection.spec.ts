import { describe, expect, it } from 'vitest';
import { resolveSelectedOntologyId, searchParamsWithOntology } from './selection';

describe('resolveSelectedOntologyId', () => {
  const ids = ['ont_a', 'ont_b'];

  it('prefers a requested id that is in the list over the stored id', () => {
    expect(resolveSelectedOntologyId(ids, 'ont_a', 'ont_b')).toBe('ont_b');
  });

  it('keeps an explicit requested id even when the list has not caught up', () => {
    expect(resolveSelectedOntologyId(ids, 'ont_b', 'ont_missing')).toBe('ont_missing');
  });

  it('uses the stored id when the address does not request an ontology', () => {
    expect(resolveSelectedOntologyId(ids, 'ont_b', null)).toBe('ont_b');
  });

  it('uses the first id when neither requested nor stored id is usable', () => {
    expect(resolveSelectedOntologyId(ids, 'ont_missing', ' ')).toBe('ont_a');
  });

  it('keeps an explicit requested id even when the list is empty', () => {
    expect(resolveSelectedOntologyId([], 'ont_a', 'ont_a')).toBe('ont_a');
  });

  it('returns null when the list is empty and nothing is requested', () => {
    expect(resolveSelectedOntologyId([], 'ont_a', null)).toBeNull();
  });
});

describe('searchParamsWithOntology', () => {
  it('sets ontology and keeps the other parameters', () => {
    const current = new URLSearchParams('tab=datasources&ontology=ont_old');
    const next = searchParamsWithOntology(current, 'ont_new');
    expect(next.get('tab')).toBe('datasources');
    expect(next.get('ontology')).toBe('ont_new');
    expect(current.get('ontology')).toBe('ont_old');
  });

  it('removes ontology and keeps the other parameters when the id is null', () => {
    const current = new URLSearchParams('tab=datasources&ontology=ont_old');
    const next = searchParamsWithOntology(current, null);
    expect(next.get('tab')).toBe('datasources');
    expect(next.has('ontology')).toBe(false);
  });
});
