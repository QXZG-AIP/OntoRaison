import { readFileSync } from 'node:fs';
import { parseOntology, validateOntology } from './src/components/Ontology/model';
import { migrateLegacyMetrics, metricIssues } from './src/components/Ontology/metric';

const source = readFileSync('/Users/zkc/Applications/apps/Ontology/production-line.aol.yaml', 'utf8');
const before = parseOntology(source);
console.log('legacy', before.legacyMetrics, 'top metrics', before.metrics.length);
const { source: migrated, report } = migrateLegacyMetrics(source);
console.log(JSON.stringify(report, null, 1));
const after = parseOntology(migrated);
console.log('after legacy', after.legacyMetrics, after.metrics.length, after.standards.length);
console.log(metricIssues(after).map((i) => `${i.level} ${i.rule} ${i.message}`).join('\n'));
console.log('validate errors', validateOntology(migrated).length);
const start = migrated.indexOf('\nmetrics:');
console.log(migrated.slice(start, start + 200000));
