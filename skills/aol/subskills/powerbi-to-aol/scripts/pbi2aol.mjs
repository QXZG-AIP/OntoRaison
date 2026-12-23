#!/usr/bin/env node
// powerbi-to-aol compiler-mode CLI: init | show | check | publish | bind | status

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { extractSource } from './source/extract.mjs';
import { buildFacts } from './source/fields.mjs';
import { showOverview, showTable, showField } from './source/show.mjs';
import { loadDesign } from './compile/design.mjs';
import { runCheck } from './compile/diagnostics.mjs';
import { compileOntology } from './compile/ontology.mjs';
import { compileBlueprint } from './compile/blueprint.mjs';
import { compileConfirmations } from './compile/confirmations.mjs';
import { updateLock } from './compile/lock.mjs';
import { writeFileAtomic } from './compile/runtime.mjs';
import { createPlatformClient } from './platform/api.mjs';
import { publishOntologyPhase1 } from './platform/publish.mjs';
import { checkDatasourceReadiness } from './bind/readiness.mjs';
import { compileBindingCandidates, compileRelationshipCandidates, assembleVerifiedBindingYaml } from './bind/sql.mjs';
import { verifyCandidates, verifyRelationships } from './bind/verify.mjs';

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  const pos = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i++;
      } else {
        flags[k] = true;
      }
    } else {
      pos.push(argv[i]);
    }
  }
  return { cmd, flags, pos };
}

function defaultRunDir(inputPath, dataDir) {
  const base = dataDir || path.resolve('data');
  const id = crypto.createHash('sha1').update(path.resolve(inputPath)).digest('hex').slice(0, 12);
  return path.join(base, 'powerbi', id);
}

async function main() {
  const { cmd, flags, pos } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log('Usage: pbi2aol.mjs <init|show|check|publish|bind|status> [--run <dir>] [--input <path>] [--api <url>]');
    process.exit(0);
  }

  if (cmd === 'init') {
    const input = flags.input || pos[0];
    if (!input) throw new Error('init requires --input <path>');
    const runDir = flags.run || defaultRunDir(input, flags['data-dir']);
    const sourceModel = extractSource(input);
    const facts = buildFacts(sourceModel);
    writeFileAtomic(path.join(runDir, 'source', 'facts.json'), JSON.stringify(facts, null, 2));
    fs.mkdirSync(path.join(runDir, 'design'), { recursive: true });
    console.log(`Initialized run at: ${runDir}`);
    console.log(showOverview(facts));
    console.log(`\nNext: edit ${path.join(runDir, 'design', '_model.yaml')} and run: node pbi2aol.mjs check --run "${runDir}"`);
    return;
  }

  const runDir = flags.run || pos[0];
  if (!runDir) throw new Error(`${cmd} requires --run <dir>`);
  const factsPath = path.join(runDir, 'source', 'facts.json');
  if (!fs.existsSync(factsPath)) throw new Error(`Run not initialized: missing ${factsPath}`);
  const facts = JSON.parse(fs.readFileSync(factsPath, 'utf8'));

  if (cmd === 'show') {
    const what = pos[0] || flags.what || 'overview';
    const target = pos[1] || flags.target;
    if (what === 'overview') console.log(showOverview(facts));
    else if (what === 'table') console.log(showTable(facts, target, { page: Number(flags.page || 1) }));
    else if (what === 'field') console.log(showField(facts, target));
    else throw new Error(`Unknown show target: ${what}`);
    return;
  }

  if (cmd === 'check') {
    const design = await loadDesign(path.join(runDir, 'design'));
    const lockPath = path.join(runDir, 'design.lock');
    const prevLock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : null;
    const res = runCheck(facts, design, prevLock);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(10);

    const onto = await compileOntology(design, facts);
    if (!onto.validation.valid) {
      console.error('AOL validation errors:', JSON.stringify(onto.validation.errors, null, 2));
      process.exit(10);
    }
    const bp = compileBlueprint(design, facts, onto);
    const confirmations = compileConfirmations(design);
    const nextLock = updateLock(facts, design);
    writeFileAtomic(path.join(runDir, 'out', 'ontology.aol.yaml'), onto.yaml);
    writeFileAtomic(path.join(runDir, 'out', 'blueprint.json'), JSON.stringify(bp, null, 2));
    writeFileAtomic(path.join(runDir, 'out', 'todos.json'), JSON.stringify(bp.todos, null, 2));
    writeFileAtomic(path.join(runDir, 'out', 'confirmations.json'), JSON.stringify(confirmations, null, 2));
    writeFileAtomic(lockPath, JSON.stringify(nextLock, null, 2));
    console.log(`\nCheck passed. Compiled ontology & blueprint to ${path.join(runDir, 'out')}.`);
    console.log(`Next: node pbi2aol.mjs publish --run "${runDir}"`);
    return;
  }

  if (cmd === 'publish') {
    const ontoYaml = fs.readFileSync(path.join(runDir, 'out', 'ontology.aol.yaml'), 'utf8');
    const bp = JSON.parse(fs.readFileSync(path.join(runDir, 'out', 'blueprint.json'), 'utf8'));
    const confPath = path.join(runDir, 'out', 'confirmations.json');
    const confirmations = fs.existsSync(confPath) ? JSON.parse(fs.readFileSync(confPath, 'utf8')) : [];
    const client = createPlatformClient({ baseUrl: flags.api || process.env.ONTORAISON_API || 'http://127.0.0.1:3088' });
    const pub = await publishOntologyPhase1({
      client,
      publishPath: path.join(runDir, 'publish.json'),
      ontologyKey: bp.ontology.name.toLowerCase(),
      displayName: bp.ontology.displayName || bp.ontology.name,
      yaml: ontoYaml,
      version: bp.ontology.version,
      confirmations,
    });
    const readiness = await checkDatasourceReadiness(client, bp);
    console.log(JSON.stringify({ publish: pub, readiness }, null, 2));
    if (readiness.status === 'waiting_datasource') process.exit(20);
    return;
  }

  if (cmd === 'bind') {
    const ontoYaml = fs.readFileSync(path.join(runDir, 'out', 'ontology.aol.yaml'), 'utf8');
    const bp = JSON.parse(fs.readFileSync(path.join(runDir, 'out', 'blueprint.json'), 'utf8'));
    const client = createPlatformClient({ baseUrl: flags.api || process.env.ONTORAISON_API || 'http://127.0.0.1:3088' });
    const readiness = await checkDatasourceReadiness(client, bp);
    if (readiness.status === 'waiting_datasource') {
      console.log(JSON.stringify(readiness, null, 2));
      process.exit(20);
    }
    const { classCandidates } = compileBindingCandidates(bp, readiness.matched, {
      permissionConfirmed: Boolean(flags['confirm-permissions']),
    });
    const queryFn = (dsId, sql) => client.queryDatasource(dsId, sql);
    const classes = await verifyCandidates(queryFn, classCandidates);
    const relationships = await verifyRelationships(queryFn, compileRelationshipCandidates(bp, classes));
    const assembled = await assembleVerifiedBindingYaml({
      ontologyName: bp.ontology.name,
      ontologyVersion: bp.ontology.version,
      ontologyYaml: ontoYaml,
      verifiedClasses: classes,
      verifiedRelationships: relationships,
    });
    const summarize = (list) => list.map(({ name, status, reason, unmapped, evidence, identityUnique }) => ({
      name, status, ...(identityUnique === false ? { identityUnique } : {}), ...(reason ? { reason } : {}), ...(unmapped?.length ? { unmapped } : {}), ...(evidence ? { evidence } : {}),
    }));
    const complete = assembled.pairValidation.valid
      && [...classes, ...relationships].every((x) => x.status === 'verified' && !x.unmapped?.length);
    const report = {
      state: complete ? 'binding_ready' : 'binding_partial',
      pairValidation: assembled.pairValidation,
      classes: summarize(classes),
      relationships: summarize(relationships),
    };
    writeFileAtomic(path.join(runDir, 'out', 'binding_report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!assembled.pairValidation.valid) {
      console.error('Binding was not written: it did not pass validation.');
      process.exit(10);
    }
    writeFileAtomic(path.join(runDir, 'out', 'binding.yaml'), assembled.bindingYaml);
    return;
  }

  if (cmd === 'status') {
    const pubPath = path.join(runDir, 'publish.json');
    const pub = fs.existsSync(pubPath) ? JSON.parse(fs.readFileSync(pubPath, 'utf8')) : null;
    const hasOut = fs.existsSync(path.join(runDir, 'out', 'ontology.aol.yaml'));
    const reportPath = path.join(runDir, 'out', 'binding_report.json');
    const bindReport = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
    const state = bindReport ? bindReport.state : pub?.receipt ? 'ontology_published' : hasOut ? 'ready_to_publish' : 'design_incomplete';
    console.log(JSON.stringify({ runDir, state, ontologyId: pub?.receipt?.ontologyId || null }, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
