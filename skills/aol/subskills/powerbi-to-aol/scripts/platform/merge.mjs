import { loadYaml } from '../compile/runtime.mjs';

function deepEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeSection(sectionName, baseSec = {}, localSec = {}, remoteSec = {}, conflicts) {
  const keys = new Set([...Object.keys(baseSec), ...Object.keys(localSec), ...Object.keys(remoteSec)]);
  const out = {};
  for (const k of keys) {
    const b = baseSec[k];
    const l = localSec[k];
    const r = remoteSec[k];
    const localChanged = !deepEq(b, l);
    const remoteChanged = !deepEq(b, r);

    if (!localChanged && !remoteChanged) {
      if (l !== undefined) out[k] = l;
    } else if (localChanged && !remoteChanged) {
      if (l !== undefined) out[k] = l;
    } else if (!localChanged && remoteChanged) {
      if (r !== undefined) out[k] = r;
    } else if (deepEq(l, r)) {
      if (l !== undefined) out[k] = l;
    } else {
      // Conflict: preserve remote (user version) and record TODO
      if (r !== undefined) out[k] = r;
      conflicts.push({
        on: `${sectionName}.${k}`,
        ask: `平台上的 ${sectionName}.${k} 已被用户修改，与本次生成结果冲突，请确认是否保留用户版本`,
        assume: '已保留平台用户版本',
        basis: '事实',
      });
    }
  }
  return out;
}

export function threeWayMergeYaml(baseYaml, localYaml, remoteYaml) {
  const YAML = loadYaml();
  const base = YAML.parse(baseYaml) || {};
  const local = YAML.parse(localYaml) || {};
  const remote = YAML.parse(remoteYaml) || {};

  const conflicts = [];
  const merged = {
    ...local,
    classes: mergeSection('classes', base.classes, local.classes, remote.classes, conflicts),
  };
  const rels = mergeSection('relationships', base.relationships, local.relationships, remote.relationships, conflicts);
  if (Object.keys(rels).length > 0) merged.relationships = rels;
  const mets = mergeSection('metrics', base.metrics, local.metrics, remote.metrics, conflicts);
  if (Object.keys(mets).length > 0) merged.metrics = mets;

  return {
    merged,
    yaml: YAML.stringify(merged, { lineWidth: 120 }),
    conflicts,
  };
}
