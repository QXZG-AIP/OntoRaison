import { randomBytes } from 'node:crypto';
import type { TOntologyBinding } from '@ontology/shared';
import { StorageNotInitializedError } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type { BindingRecord, Storage } from '../../storage/ports.js';
import { redactSecrets } from '../datasource/crypto.js';
import { listTableColumns } from '../datasource/drivers.js';
import { loadDatasourceConfigByName } from '../datasource/service.js';
import { getOntologyDocument, OntologyDocumentError } from '../ontology/documentService.js';
import { collectBindingColumnIssues, collectRelationshipPropertyIssues } from './columns.js';
import {
  expandEmptyRelationshipJoinColumns,
  parseAndValidateBindingContent,
  type BindingContentMetadata,
  type BindingValidationResult,
} from './validate.js';

export type CreateBindingInput = {
  ontologyId: string;
  content: string;
  actorId?: string;
};

export type UpdateBindingInput = CreateBindingInput & {
  bindingId: string;
  expectedRevision: number;
};

/** Replaces the old model-registry guard so the REST error body stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new OntologyDocumentError(
        'OntologyBinding model is not registered.',
        500,
        'NOT_CONFIGURED',
      );
    }
    throw error;
  }
}

function toIso(value?: Date | string | null): string {
  return value ? new Date(value).toISOString() : new Date(0).toISOString();
}

export function toBinding(doc: BindingRecord): TOntologyBinding {
  return {
    id: doc.id,
    ontologyId: doc.ontologyId,
    bindingKey: doc.bindingKey,
    boundOntology: doc.boundOntology,
    boundOntologyVersion: doc.boundOntologyVersion ?? '',
    description: doc.description ?? '',
    content: doc.content,
    revision: doc.revision,
    createdAt: toIso(doc.createdAt),
    updatedAt: toIso(doc.updatedAt),
  };
}

async function requireValidContent(ontologyId: string, content: string) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new OntologyDocumentError('Binding content is required.', 400, 'INVALID_INPUT');
  }
  const ontology = await getOntologyDocument(ontologyId);
  const validated = await validateBindingForOntology(
    content,
    ontology.ontologyKey,
    ontology.content,
  );
  return {
    bindingKey: validated.bindingKey,
    boundOntology: validated.boundOntology,
    boundOntologyVersion: validated.boundOntologyVersion,
    description: validated.description,
  };
}

export async function validateBindingForOntology(
  content: string,
  ontologyKey: string,
  ontologyContent: string,
): Promise<BindingContentMetadata & { hasBindings: boolean }> {
  const inspected = await inspectBindingForOntology(content, ontologyKey, ontologyContent);
  if (inspected.validation.errors.length > 0) {
    throw new OntologyDocumentError(
      inspected.validation.errors.map((issue) => issue.message).join('\n'),
      400,
      'INVALID_CONTENT',
    );
  }
  return { ...inspected.metadata, hasBindings: inspected.hasBindings };
}

/** Validates a binding without persisting it so the editor can render warnings separately. */
export async function inspectBindingForOntology(
  content: string,
  ontologyKey: string,
  ontologyContent: string,
): Promise<{ metadata: BindingContentMetadata; hasBindings: boolean; validation: BindingValidationResult }> {
  const parsed = parseAndValidateBindingContent(content, ontologyKey, ontologyContent);
  const lookup = async (connectionName: string, tableName: string) => {
    const config = await loadDatasourceConfigByName(connectionName);
    if (!config) {
      return { error: 'not_found' };
    }
    try {
      return { columns: await listTableColumns(config, tableName) };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'connection failed';
      return { error: redactSecrets(message) };
    }
  };
  const columnIssues = await collectBindingColumnIssues(content, ontologyContent, lookup);
  const propertyIssues = await collectRelationshipPropertyIssues(content, ontologyContent, lookup);
  const errors = [
    ...parsed.structural.filter((issue) => issue.level === 'error'),
    ...columnIssues.map((message) => ({
      code: 'BINDING_REFERENCE',
      level: 'error' as const,
      path: '',
      message,
    })),
    ...propertyIssues.filter((issue) => issue.level === 'error'),
  ];
  const warnings = [
    ...parsed.structural.filter((issue) => issue.level === 'warning'),
    ...propertyIssues.filter((issue) => issue.level === 'warning'),
  ];
  return {
    metadata: parsed.metadata,
    hasBindings: parsed.hasBindings,
    validation: { errors, warnings },
  };
}

async function assertKeyAvailable(
  ontologyId: string,
  bindingKey: string,
  exceptId?: string,
): Promise<void> {
  const clash = await requireStore().bindings.findClash(ontologyId, bindingKey, exceptId);
  if (clash) {
    throw new OntologyDocumentError(
      `Binding “${bindingKey}” already exists for this ontology.`,
      409,
      'CONFLICT',
    );
  }
}

async function requireBinding(ontologyId: string, bindingId: string): Promise<BindingRecord> {
  const existing = await requireStore().bindings.findById(ontologyId, bindingId);
  if (!existing) {
    throw new OntologyDocumentError('Binding not found.', 404, 'NOT_FOUND');
  }
  return existing;
}

export async function listBindings(ontologyId: string): Promise<TOntologyBinding[]> {
  await getOntologyDocument(ontologyId);
  const docs = await requireStore().bindings.list(ontologyId);
  return docs.map(toBinding);
}

export async function createBinding(input: CreateBindingInput): Promise<TOntologyBinding> {
  const content = expandEmptyRelationshipJoinColumns(input.content);
  const metadata = await requireValidContent(input.ontologyId, content);
  await assertKeyAvailable(input.ontologyId, metadata.bindingKey);
  const doc = await requireStore().bindings.insert({
    id: `bind_${randomBytes(8).toString('hex')}`,
    ontologyId: input.ontologyId,
    ...metadata,
    content,
    revision: 1,
    deletedAt: null,
    createdBy: input.actorId,
    updatedBy: input.actorId,
  });
  return toBinding(doc);
}

export async function updateBinding(input: UpdateBindingInput): Promise<TOntologyBinding> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new OntologyDocumentError(
      'expectedRevision must be a positive integer.',
      400,
      'INVALID_INPUT',
    );
  }
  const existing = await requireBinding(input.ontologyId, input.bindingId);
  if (existing.revision !== input.expectedRevision) {
    throw new OntologyDocumentError(
      'Binding has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }
  const content = expandEmptyRelationshipJoinColumns(input.content);
  const metadata = await requireValidContent(input.ontologyId, content);
  await assertKeyAvailable(input.ontologyId, metadata.bindingKey, existing.id);
  const updated = await requireStore().bindings.updateIfRevision(
    existing.id,
    input.expectedRevision,
    {
      bindingKey: metadata.bindingKey,
      boundOntology: metadata.boundOntology,
      boundOntologyVersion: metadata.boundOntologyVersion,
      description: metadata.description,
      content,
      revision: input.expectedRevision + 1,
      updatedBy: input.actorId,
    },
  );
  if (!updated) {
    throw new OntologyDocumentError(
      'Binding has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }
  return toBinding(updated);
}

export async function expandStoredRelationshipJoins(
  ontologyId: string,
  version: string,
  actorId?: string,
): Promise<void> {
  const store = requireStore();
  const bindings = await store.bindings.list(ontologyId);
  for (const binding of bindings) {
    if (binding.boundOntologyVersion !== version) {
      continue;
    }
    const content = expandEmptyRelationshipJoinColumns(binding.content);
    if (content === binding.content) {
      continue;
    }
    const updated = await store.bindings.updateIfRevision(binding.id, binding.revision, {
      content,
      revision: binding.revision + 1,
      updatedBy: actorId,
    });
    if (!updated) {
      throw new OntologyDocumentError(
        'Binding has been modified by another user.',
        409,
        'REVISION_CONFLICT',
      );
    }
  }
}

export async function deleteBinding(
  ontologyId: string,
  bindingId: string,
): Promise<{ deleted: true }> {
  const existing = await requireBinding(ontologyId, bindingId);
  await requireStore().bindings.softDelete(existing.id, new Date());
  return { deleted: true };
}
