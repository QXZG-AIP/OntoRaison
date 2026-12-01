import test from 'node:test';
import assert from 'node:assert/strict';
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
