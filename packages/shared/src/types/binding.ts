/** Stored data-source binding document (YAML) bound to one ontology. */
export type IOntologyBinding = {
  id: string;
  ontologyId: string;
  bindingKey: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description: string;
  content: string;
  revision: number;
  deletedAt?: Date | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
};
