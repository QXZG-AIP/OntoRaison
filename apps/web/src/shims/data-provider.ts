export * from '@ontology/shared';

export const SystemRoles = {
  ADMIN: 'ADMIN',
  USER: 'USER',
} as const;

export const QueryKeys = {
  ontologies: 'ontologies',
  ontology: 'ontology',
  ontologyVersions: 'ontologyVersions',
  ontologyBindings: 'ontologyBindings',
  ontologyConfirmations: 'ontologyConfirmations',
  datasources: 'datasources',
} as const;

export const MutationKeys = {
  createOntology: 'createOntology',
  updateOntology: 'updateOntology',
  deleteOntology: 'deleteOntology',
  applyOntology: 'applyOntology',
  createOntologyBinding: 'createOntologyBinding',
  updateOntologyBinding: 'updateOntologyBinding',
  toggleCaliberConfirmation: 'toggleCaliberConfirmation',
  syncCaliberConfirmations: 'syncCaliberConfirmations',
} as const;
