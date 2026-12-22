import fs from 'node:fs';
import crypto from 'node:crypto';
import { writeFileAtomic } from '../compile/runtime.mjs';
import { threeWayMergeYaml } from './merge.mjs';

function sha(text) {
  return crypto.createHash('sha256').update(text || '').digest('hex').slice(0, 16);
}

function readPublishState(publishPath) {
  if (!fs.existsSync(publishPath)) return null;
  return JSON.parse(fs.readFileSync(publishPath, 'utf8'));
}

export async function publishOntologyPhase1({
  client,
  publishPath,
  ontologyKey,
  displayName,
  yaml,
  version = '0.1.0',
  bindingYaml = undefined,
  confirmations = undefined,
  sourceSession = 'powerbi-to-aol',
}) {
  const prev = readPublishState(publishPath);
  const contentHash = sha(yaml);
  const bindingHash = bindingYaml ? sha(bindingYaml) : null;
  const confirmationsHash = Array.isArray(confirmations) && confirmations.length > 0
    ? sha(JSON.stringify(confirmations))
    : null;

  if (
    prev?.receipt?.ontologyId &&
    prev.receipt.contentHash === contentHash &&
    prev.receipt.bindingHash === bindingHash &&
    (prev.receipt.confirmationsHash ?? null) === confirmationsHash
  ) {
    return { ontologyId: prev.receipt.ontologyId, version: prev.receipt.version, skipped: true, conflicts: [] };
  }

  // Write-ahead intent
  const intent = {
    contentHash,
    bindingHash,
    ontologyKey,
    displayName,
    version,
    startedAt: new Date().toISOString(),
  };
  writeFileAtomic(publishPath, JSON.stringify({ ...prev, intent }, null, 2));

  let ontologyId = prev?.receipt?.ontologyId || null;
  let finalYaml = yaml;
  let conflicts = [];

  if (!ontologyId) {
    // Check if already created on platform by displayName or ontologyKey
    const existingList = await client.listOntologies();
    const list = Array.isArray(existingList) ? existingList : existingList?.items || [];
    const found = list.find((o) => o.displayName === displayName || o.ontologyKey === ontologyKey);
    if (found) {
      ontologyId = found.id;
    } else {
      const created = await client.createOntology({
        ontologyKey,
        displayName,
        content: finalYaml,
        ...(bindingYaml ? { binding: bindingYaml } : {}),
      });
      ontologyId = created.id;
    }
  }

  const live = await client.getOntology(ontologyId);
  const liveContent = live?.content || '';
  const liveBinding = bindingYaml !== undefined ? bindingYaml : live?.binding;

  // If platform content diverged from last published base, perform element-level three-way merge
  if (prev?.receipt?.publishedYaml && liveContent && sha(liveContent) !== sha(prev.receipt.publishedYaml)) {
    const merged = threeWayMergeYaml(prev.receipt.publishedYaml, finalYaml, liveContent);
    finalYaml = merged.yaml;
    conflicts = merged.conflicts;
  }

  if (sha(liveContent) !== sha(finalYaml) || (bindingYaml && sha(live?.binding || '') !== sha(bindingYaml))) {
    await client.updateOntology(ontologyId, {
      content: finalYaml,
      ...(liveBinding ? { binding: typeof liveBinding === 'string' ? { content: liveBinding } : liveBinding } : {}),
      expectedRevision: live?.revision,
    });
  }

  // The versions endpoint saves the content snapshot itself and requires the
  // current revision for optimistic concurrency.
  const latest = await client.getOntology(ontologyId);
  await client.publishVersion(ontologyId, {
    content: finalYaml,
    expectedRevision: latest?.revision,
    ...(liveBinding ? { binding: typeof liveBinding === 'string' ? { content: liveBinding } : liveBinding } : {}),
    source: 'import',
  });

  let confirmationsSynced = 0;
  if (Array.isArray(confirmations) && confirmations.length > 0 && typeof client.putConfirmations === 'function') {
    await client.putConfirmations(ontologyId, { units: confirmations, sourceSession });
    confirmationsSynced = confirmations.length;
  }

  // Read-back verification
  const after = await client.getOntology(ontologyId);
  const receipt = {
    ontologyId,
    version,
    revision: after?.revision,
    contentHash: sha(finalYaml),
    bindingHash,
    confirmationsHash,
    confirmationsSynced,
    publishedYaml: finalYaml,
    publishedAt: new Date().toISOString(),
  };
  writeFileAtomic(publishPath, JSON.stringify({ intent, receipt, conflicts }, null, 2));

  return { ontologyId, version, skipped: false, conflicts, confirmationsSynced };
}
