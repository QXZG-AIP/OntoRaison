/** An unfinished inspector form that the toolbar must include before saving. */
export type PendingInspectorEdit = { apply: (() => string | null) | null };

export type InspectorSelectionKind =
  | 'ontology'
  | 'class'
  | 'property'
  | 'relationship'
  | 'function'
  | 'metric'
  | 'standard';

export type InspectorFormValues = {
  name: string;
  displayName: string;
  aliases: string[];
  labels: string[];
  description: string;
  version: string;
  abstract: boolean;
  instantiable: boolean;
  cardinality: string;
  from: string;
  to: string;
  datatype: string;
  values: string;
  required: boolean;
  definition: string;
  guidance: string;
};

type InspectorSelectionValue = {
  ontology?: string;
  version?: string;
  name?: string;
  displayName?: string;
  aliases?: string[];
  labels?: string[];
  description?: string;
  abstract?: boolean;
  instantiable?: boolean;
  cardinality?: string;
  from?: string;
  to?: string;
  datatype?: string;
  values?: string[];
  required?: boolean;
  definition?: string;
  guidance?: string;
};

export type InspectorSelection = {
  kind: InspectorSelectionKind;
  value: InspectorSelectionValue;
};

function text(value: string | undefined): string {
  return value ?? '';
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

export function hasUnsavedInspectorChanges(
  selection: InspectorSelection,
  form: InspectorFormValues,
): boolean {
  const value = selection.value;
  switch (selection.kind) {
    case 'ontology':
      return (
        form.name !== text(value.ontology) ||
        form.version !== text(value.version) ||
        text(form.displayName) !== text(value.displayName) ||
        text(form.description) !== text(value.description)
      );
    case 'class':
      return (
        form.name !== text(value.name) ||
        text(form.displayName) !== text(value.displayName) ||
        !sameList(form.aliases, value.aliases ?? []) ||
        !sameList(form.labels, value.labels ?? []) ||
        text(form.description) !== text(value.description) ||
        form.abstract !== Boolean(value.abstract) ||
        form.instantiable !== Boolean(value.instantiable)
      );
    case 'property':
      return (
        form.name !== text(value.name) ||
        form.datatype !== text(value.datatype) ||
        form.values !== (value.values ?? []).join('\n') ||
        text(form.description) !== text(value.description) ||
        form.required !== Boolean(value.required)
      );
    case 'relationship':
      return (
        form.name !== text(value.name) ||
        text(form.displayName) !== text(value.displayName) ||
        form.from !== text(value.from) ||
        form.to !== text(value.to) ||
        text(form.description) !== text(value.description) ||
        form.cardinality !== text(value.cardinality) ||
        !sameList(form.labels, value.labels ?? [])
      );
    case 'function':
      return (
        form.name !== text(value.name) ||
        text(form.displayName) !== text(value.displayName) ||
        text(form.description) !== text(value.description) ||
        form.definition !== text(value.definition)
      );
    case 'metric':
      return (
        form.name !== text(value.name) ||
        text(form.displayName) !== text(value.displayName) ||
        !sameList(form.aliases, value.aliases ?? []) ||
        !sameList(form.labels, value.labels ?? []) ||
        text(form.description) !== text(value.description) ||
        form.guidance !== text(value.guidance)
      );
    case 'standard':
      return (
        form.name !== text(value.name) ||
        text(form.displayName) !== text(value.displayName) ||
        text(form.description) !== text(value.description) ||
        form.definition !== text(value.definition) ||
        !sameList(form.labels, value.labels ?? [])
      );
    default:
      return false;
  }
}
