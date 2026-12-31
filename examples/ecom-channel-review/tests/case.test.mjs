import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '../../..');
const casePath = path.join(root, 'examples/ecom-channel-review/case.yaml');

test('ecom-channel-review case.yaml is a loadable guide case', () => {
  const text = readFileSync(casePath, 'utf8');
  const doc = parse(text);
  assert.equal(doc.id, 'ecom-channel-review');
  assert.equal(path.basename(path.dirname(casePath)), doc.id);
  for (const key of ['title', 'summary', 'intro', 'brief', 'scenarios', 'datasource']) {
    assert.equal(typeof doc[key], 'string', key);
    assert.ok(doc[key].trim().length > 0, key);
  }
  assert.ok(existsSync(path.join(root, doc.brief)), doc.brief);
  assert.ok(existsSync(path.join(root, doc.scenarios)), doc.scenarios);
  assert.ok(Array.isArray(doc.setup) && doc.setup.length >= 1);
  for (const step of doc.setup) {
    assert.equal(typeof step.description, 'string');
    assert.ok(step.description.trim().length > 0);
    assert.ok(existsSync(path.join(root, step.command)), step.command);
    assert.ok(existsSync(path.join(root, step.windows)), step.windows);
  }
  assert.ok(Array.isArray(doc.analysis.questions) && doc.analysis.questions.length >= 2);
  for (const question of doc.analysis.questions) {
    assert.equal(typeof question, 'string');
    assert.ok(question.trim().length > 0);
  }
  assert.ok(Array.isArray(doc.followUps) && doc.followUps.length >= 3);
  const usedQuestions = new Set(doc.analysis.questions.map((question) => question.trim()));
  for (const question of doc.followUps) {
    assert.equal(typeof question, 'string');
    assert.ok(question.trim().length > 0);
    assert.ok(!usedQuestions.has(question.trim()), `duplicate case question: ${question}`);
    usedQuestions.add(question.trim());
  }
  assert.ok(Array.isArray(doc.checklist.reportCovers));
  assert.ok(doc.checklist.reportCovers.length >= 1);
  for (const item of doc.checklist.reportCovers) {
    assert.equal(typeof item, 'string');
    assert.ok(item.trim().length > 0);
  }
  assert.equal(doc.answer, undefined);
  assert.equal(doc.expected, undefined);
});

test('ecom-channel-review e2e fixture declares individuals and a toValueMap that leaves cancelled unmapped', () => {
  const ontologyPath = path.join(root, 'examples/ecom-channel-review/e2e/ecom.channel.review.aol.yaml');
  const bindingPath = path.join(root, 'examples/ecom-channel-review/e2e/ecom.channel.review.sqlite.aol.binding.yaml');
  assert.ok(existsSync(ontologyPath), ontologyPath);
  assert.ok(existsSync(bindingPath), bindingPath);

  const ontology = parse(readFileSync(ontologyPath, 'utf8'));
  const binding = parse(readFileSync(bindingPath, 'utf8'));
  assert.equal(typeof ontology.individuals, 'object');
  assert.ok(ontology.individuals && Object.keys(ontology.individuals).length > 0);
  const toValueMap = binding.relationshipBindings?.hasStatus?.target?.toValueMap;
  assert.equal(typeof toValueMap, 'object');
  assert.ok(toValueMap && Object.keys(toValueMap).length > 0);
  assert.equal(Object.hasOwn(toValueMap, 'cancelled'), false);
  assert.equal(Object.values(toValueMap).includes('cancelled'), false);

  assert.equal(binding.boundOntologyVersion, ontology.version);
  assert.deepEqual(Object.keys(toValueMap).sort(), ['created', 'done', 'paid', 'refunded', 'shipped']);

  const targetClass = binding.relationshipBindings.hasStatus.target.class;
  for (const individualName of Object.values(toValueMap)) {
    const individual = ontology.individuals[individualName];
    assert.ok(individual, `toValueMap value ${individualName} is not a declared individual`);
    assert.equal(individual.type, targetClass, `${individualName} is not a ${targetClass}`);
  }

  for (const [name, individual] of Object.entries(ontology.individuals)) {
    assert.ok(Array.isArray(individual.aliases) && individual.aliases.length > 0, `${name} aliases`);
    assert.ok(Array.isArray(individual.labels) && individual.labels.length > 0, `${name} labels`);
    assert.ok(individual.properties && typeof individual.properties === 'object' && Object.keys(individual.properties).length > 0, `${name} properties`);
  }
});

const validatorBin = path.join(root, 'tools/aol-validator/dist/bin.js');

test('ecom-channel-review e2e fixture passes the AOL validator (schema + R59/R60/B34/B36/B37)', { skip: existsSync(validatorBin) ? false : 'validator dist missing; run npm run build:validator first' }, () => {
  const e2eDir = path.join(root, 'examples/ecom-channel-review/e2e');
  // execFileSync throws on non-zero exit, failing the test on any error finding.
  execFileSync('node', [validatorBin, e2eDir], { stdio: 'pipe' });
});
