import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseTmdl, astToTmdlObjects } from './tmdl.mjs';
import { parseBimObject } from './bim.mjs';
import { extractPbit } from './pbit.mjs';
import { parseXmlaInfo } from './xmla.mjs';
import { extractPbipReport } from './report.mjs';
import { redactDeep } from './credentials.mjs';

function walkTmdlFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkTmdlFiles(full));
    else if (entry.name.endsWith('.tmdl')) files.push(full);
  }
  return files.sort();
}

function findSiblingReportDir(semanticModelDir) {
  if (semanticModelDir.endsWith('.SemanticModel')) {
    const candidate = semanticModelDir.replace(/\.SemanticModel$/, '.Report');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
  }
  return null;
}

function extractTmdlDir(inputDir) {
  const defDir = fs.existsSync(path.join(inputDir, 'definition'))
    ? path.join(inputDir, 'definition')
    : inputDir;
  const tmdlFiles = walkTmdlFiles(defDir);
  if (tmdlFiles.length === 0) {
    throw new Error(`No .tmdl files found under ${defDir}`);
  }

  const hash = crypto.createHash('sha256');
  const merged = {
    format: 'tmdl',
    sourcePath: path.resolve(inputDir),
    tmdlFileCount: tmdlFiles.length,
    database: null,
    model: null,
    tables: [],
    relationships: [],
    expressions: [],
    roles: [],
    perspectives: [],
    cultures: [],
    dataSources: [],
    report: null,
  };

  for (const file of tmdlFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    hash.update(path.relative(defDir, file));
    hash.update('\0');
    hash.update(raw);
    const ast = parseTmdl(raw, file);
    const objs = astToTmdlObjects(ast);
    if (objs.database) merged.database = objs.database;
    if (objs.model) merged.model = objs.model;
    merged.tables.push(...objs.tables);
    merged.relationships.push(...objs.relationships);
    merged.expressions.push(...objs.expressions);
    merged.roles.push(...objs.roles);
    merged.perspectives.push(...objs.perspectives);
    merged.cultures.push(...objs.cultures);
    merged.dataSources.push(...objs.dataSources);
  }

  merged.fingerprint = hash.digest('hex').slice(0, 16);
  const reportDir = findSiblingReportDir(path.resolve(inputDir));
  if (reportDir) {
    merged.report = extractPbipReport(reportDir);
  }
  return redactDeep(merged);
}

export function extractSource(inputPath) {
  const abs = path.resolve(inputPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Input path does not exist: ${abs}`);
  }

  const stat = fs.statSync(abs);
  if (stat.isDirectory()) {
    return extractTmdlDir(abs);
  }

  const ext = path.extname(abs).toLowerCase();
  if (ext === '.pbix') {
    throw new Error(
      `Binary .pbix files are not decoded directly. Open "${path.basename(abs)}" in Power BI Desktop and Save As PBIP (.SemanticModel + .Report), then re-run.`,
    );
  }
  if (ext === '.pbit') {
    const model = extractPbit(abs);
    model.sourcePath = abs;
    model.fingerprint = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
    return redactDeep(model);
  }
  if (ext === '.bim' || ext === '.json') {
    const raw = fs.readFileSync(abs, 'utf8');
    const json = JSON.parse(raw);
    const isXmla = json.format === 'xmla-info' || (Array.isArray(json.tables) && Array.isArray(json.columns) && !json.model);
    const model = isXmla ? parseXmlaInfo(json) : parseBimObject(json, 'bim');
    model.sourcePath = abs;
    model.fingerprint = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
    return redactDeep(model);
  }
  if (ext === '.pbip') {
    const pbip = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const dir = path.dirname(abs);
    const base = path.basename(abs, '.pbip');
    const smDir = path.join(dir, `${base}.SemanticModel`);
    if (fs.existsSync(smDir)) return extractTmdlDir(smDir);
    throw new Error(`PBIP file ${abs} does not have a sibling ${base}.SemanticModel directory (artifacts: ${JSON.stringify(pbip.artifacts || [])})`);
  }

  throw new Error(`Unsupported Power BI input format: ${abs}`);
}
