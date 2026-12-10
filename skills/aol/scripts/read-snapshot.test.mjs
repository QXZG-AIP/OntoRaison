import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { readSnapshot } from './read-snapshot.mjs';

test('each analysis keeps the content and binding from its own latest read', async (t) => {
  let revision = 0;
  const calls = [];
  const server = createServer((req, res) => {
    calls.push(req.url);
    if (revision === 0) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ version: {
      versionNumber: revision,
      content: 'ontology ' + revision,
      bindingSnapshot: revision === 3 ? null : { bindingKey: 'sales', content: 'binding ' + revision },
    } }));
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/team/api/';
  const read = async () => {
    const result = await readSnapshot(base, 'sales');
    t.after(() => rm(result.directory, { recursive: true, force: true }));
    return result;
  };

  await assert.rejects(read, /HTTP 404/);
  revision = 1;
  const first = await read();
  revision = 2;
  const [second, simultaneous] = await Promise.all([read(), read()]);
  revision = 3;
  const unbound = await read();

  assert.equal(new Set([first, second, simultaneous, unbound].map(r => r.directory)).size, 4);
  for (const [r, n] of [[first, 1], [second, 2], [simultaneous, 2]]) {
    assert.equal(r.versionNumber, n);
    assert.equal(await readFile(r.ontologyFile, 'utf8'), 'ontology ' + n);
    assert.equal(await readFile(r.bindingFile, 'utf8'), 'binding ' + n);
  }
  assert.equal(unbound.bindingFile, null);
  assert.equal(unbound.bindingKey, null);
  assert.equal(await readFile(unbound.ontologyFile, 'utf8'), 'ontology 3');
  assert.deepEqual(calls, Array(5).fill('/team/api/ontologies/sales/versions/latest'));
});
