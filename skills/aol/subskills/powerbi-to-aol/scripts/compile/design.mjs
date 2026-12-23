import fs from 'node:fs';
import path from 'node:path';
import { loadYaml } from './runtime.mjs';

export async function loadDesign(designDir) {
  const YAML = loadYaml();
  if (!fs.existsSync(designDir)) {
    return { ontology: '', displayName: '', questions: [], concepts: {}, relationships: {}, metrics: {}, exclude: [], pending: [], todos: [] };
  }

  const merged = {
    ontology: '',
    displayName: '',
    description: '',
    questions: [],
    concepts: {},
    relationships: {},
    metrics: {},
    exclude: [],
    pending: [],
    todos: [],
  };

  const files = fs
    .readdirSync(designDir)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort((a, b) => (a === '_model.yaml' ? -1 : b === '_model.yaml' ? 1 : a.localeCompare(b)));

  for (const file of files) {
    const raw = fs.readFileSync(path.join(designDir, file), 'utf8');
    const doc = YAML.parse(raw) || {};
    if (doc.ontology) merged.ontology = doc.ontology;
    if (doc.version) merged.version = String(doc.version);
    if (doc.displayName) merged.displayName = doc.displayName;
    if (doc.description) merged.description = doc.description;
    if (Array.isArray(doc.questions)) merged.questions.push(...doc.questions);
    if (doc.concepts && typeof doc.concepts === 'object') Object.assign(merged.concepts, doc.concepts);
    if (doc.relationships && typeof doc.relationships === 'object') Object.assign(merged.relationships, doc.relationships);
    if (doc.metrics && typeof doc.metrics === 'object') Object.assign(merged.metrics, doc.metrics);
    if (Array.isArray(doc.exclude)) merged.exclude.push(...doc.exclude);
    if (Array.isArray(doc.pending)) merged.pending.push(...doc.pending);
    if (Array.isArray(doc.todos)) merged.todos.push(...doc.todos);
  }

  return merged;
}
