import { describe, expect, it } from 'vitest';
import { withOntologyKey } from './documentService.js';
import { createEmptyOntologyYaml, parseAndValidateOntologyContent } from './validate.js';

describe('withOntologyKey', () => {
  it('quotes a numeric-looking ontology key so it stays a string', () => {
    const content = withOntologyKey(createEmptyOntologyYaml('2'), '2.2');

    expect(content.split('\n')[0]).toBe("ontology: '2.2'");
    const parsed = parseAndValidateOntologyContent(content);
    // The schema still rejects a key that starts with a digit, but the value
    // must reach validation as the string "2.2", never as the float 2.2.
    expect(parsed.metadata.ontologyKey).toBe('2.2');
    expect(parsed.issues).not.toContain('ontology is required.');
  });

  it('rewrites a plain ontology key without adding quotes', () => {
    const content = withOntologyKey(createEmptyOntologyYaml('Demo'), 'demo.sample');

    expect(content.split('\n')[0]).toBe('ontology: demo.sample');
    expect(parseAndValidateOntologyContent(content).metadata.ontologyKey).toBe('demo.sample');
  });
});
