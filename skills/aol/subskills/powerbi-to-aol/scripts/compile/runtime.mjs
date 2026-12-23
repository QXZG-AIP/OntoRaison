import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function findRepoRoot(startDir = __dirname) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 10; i++) {
    const ptr = path.join(dir, '.ontology-checkout');
    if (fs.existsSync(ptr)) {
      const firstLine = fs.readFileSync(ptr, 'utf8').split(/\r?\n/)[0].trim();
      if (firstLine && fs.existsSync(firstLine)) return firstLine;
    }
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const j = JSON.parse(fs.readFileSync(pkg, 'utf8'));
        if (j.name === 'ontology-platform') return dir;
      } catch { /* ignore */ }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Could not locate OntoRaison repository root');
}

let cachedYaml = null;
export function loadYaml() {
  if (cachedYaml) return cachedYaml;
  const repoRoot = findRepoRoot();
  const req = createRequire(path.join(repoRoot, 'tools', 'aol-validator', 'package.json'));
  cachedYaml = req('yaml');
  return cachedYaml;
}

let cachedValidator = null;
export async function loadValidator() {
  if (cachedValidator) return cachedValidator;
  const repoRoot = findRepoRoot();
  const distPath = path.join(repoRoot, 'tools', 'aol-validator', 'dist', 'index.js');
  if (!fs.existsSync(distPath)) {
    throw new Error(`@ontology/aol-validator is not built (${distPath}). Run "npm run build:validator".`);
  }
  cachedValidator = await import(pathToFileURL(distPath).href);
  return cachedValidator;
}

// Split a ValidationReport into errors and warnings. An unexpected shape throws,
// so a validator API change can never turn the gate into a silent pass.
export function collectFindings(report) {
  if (!Array.isArray(report?.fileReports)) throw new Error('Unexpected aol-validator report shape: missing fileReports');
  const all = report.fileReports.flatMap((fr) => fr.findings);
  const pick = (severity) =>
    all.filter((f) => f.severity === severity).map((f) => ({ ruleId: f.ruleId, key: f.location?.key || '', message: f.message }));
  return { errors: pick('error'), warnings: pick('warning') };
}

export function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}
