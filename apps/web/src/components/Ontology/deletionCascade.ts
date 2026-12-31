import type { GraphSelection } from './Inspector';
import {
  cascadeRemoveClassFromBinding,
  parseBinding,
  planClassDeletionImpact,
  planPropertyDeletionImpact,
  removeClassBindingMapping,
  type ClassDeletionImpact,
  type PropertyDeletionImpact,
  type RelationshipBindingEnd,
} from './binding/model';
import {
  deleteOntologyClass,
  deleteOntologyDataProperty,
  deleteOntologyIndividual,
  parseOntology,
} from './model';

export type OntologyDeletionPlan =
  | { kind: 'unsupported' }
  | { kind: 'blocked'; messageKey: 'com_ui_ontology_delete_property_pk_blocked' }
  | {
      kind: 'confirm';
      titleKey:
        | 'com_ui_ontology_cascade_delete_class_title'
        | 'com_ui_ontology_cascade_delete_property_title'
        | 'com_ui_ontology_cascade_delete_individual_title';
      introKey:
        | 'com_ui_ontology_cascade_delete_class_intro'
        | 'com_ui_ontology_cascade_delete_property_intro'
        | 'com_ui_ontology_cascade_delete_individual_intro';
      descriptionLines: string[];
      emptyMappingNote: boolean;
      apply: () => { nextOntology: string; nextBinding?: string };
    };

export function classDeletionImpactPaths(impact: ClassDeletionImpact): string[] {
  const lines: string[] = [];
  for (const name of impact.classBindings) {
    lines.push(`classBindings.${name}`);
  }
  for (const name of impact.relationshipBindings) {
    lines.push(`relationshipBindings.${name}`);
  }
  lines.push(...impact.datasourceResources);
  for (const alias of impact.emptyDatasourceAliases) {
    lines.push(`datasources.${alias}`);
  }
  return lines;
}

export function propertyDeletionImpactPaths(impact: PropertyDeletionImpact): string[] {
  return [...impact.mappings];
}

export function planOntologyDeletion(
  ontologySource: string,
  bindingContent: string,
  selection: GraphSelection,
): OntologyDeletionPlan {
  if (selection.kind === 'class') {
    if (selection.value.external) {
      return { kind: 'unsupported' };
    }
    const before = parseOntology(ontologySource);
    const nextOntology = deleteOntologyClass(ontologySource, selection.value.name);
    const after = parseOntology(nextOntology);
    const impact = planClassDeletionImpact(bindingContent, after, before);
    const removedOntologyRelationships = [
      ...new Set(
        before.relationships
          .filter((edge) => edge.kind === 'relationship')
          .map((edge) => edge.definitionName)
          .filter(
            (name) =>
              !after.relationships.some(
                (edge) => edge.kind === 'relationship' && edge.definitionName === name,
              ),
          ),
      ),
    ].map((name) => `relationships.${name}`);
    const removedIndividuals = before.individuals.filter(
      (item) => item.typeRef === selection.value.name,
    );
    return {
      kind: 'confirm',
      titleKey: 'com_ui_ontology_cascade_delete_class_title',
      introKey: 'com_ui_ontology_cascade_delete_class_intro',
      descriptionLines: [
        ...removedOntologyRelationships,
        ...removedIndividuals.map((item) => `individuals.${item.name}`),
        ...removedIndividuals.flatMap((item) => individualValueMapPaths(bindingContent, item.name)),
        ...classDeletionImpactPaths(impact),
      ],
      emptyMappingNote: false,
      apply: () => ({
        nextOntology,
        nextBinding: bindingContent.trim()
          ? cascadeRemoveClassFromBinding(bindingContent, selection.value.name, after, before)
          : undefined,
      }),
    };
  }

  if (selection.kind === 'property') {
    const propertyImpact = planPropertyDeletionImpact(
      bindingContent,
      selection.value.owner,
      selection.value.name,
    );
    if (propertyImpact.blocked) {
      return { kind: 'blocked', messageKey: 'com_ui_ontology_delete_property_pk_blocked' };
    }
    const model = parseOntology(ontologySource);
    const individualPaths = model.individuals
      .filter(
        (item) =>
          item.typeRef === selection.value.owner &&
          Object.prototype.hasOwnProperty.call(item.properties, selection.value.name),
      )
      .map((item) => `individuals.${item.name}.properties.${selection.value.name}`);
    const mappingPaths = propertyDeletionImpactPaths(propertyImpact);
    const paths = [...mappingPaths, ...individualPaths];
    return {
      kind: 'confirm',
      titleKey: 'com_ui_ontology_cascade_delete_property_title',
      introKey: 'com_ui_ontology_cascade_delete_property_intro',
      descriptionLines: paths,
      emptyMappingNote: mappingPaths.length === 0,
      apply: () => {
        const nextOntology = deleteOntologyDataProperty(
          ontologySource,
          selection.value.owner,
          selection.value.name,
        );
        const nextBinding =
          bindingContent.trim() && mappingPaths.length > 0
            ? removeClassBindingMapping(bindingContent, selection.value.owner, selection.value.name)
            : undefined;
        return { nextOntology, nextBinding };
      },
    };
  }

  if (selection.kind === 'individual') {
    return {
      kind: 'confirm',
      titleKey: 'com_ui_ontology_cascade_delete_individual_title',
      introKey: 'com_ui_ontology_cascade_delete_individual_intro',
      descriptionLines: individualValueMapPaths(bindingContent, selection.value.name),
      emptyMappingNote: false,
      apply: () => ({
        nextOntology: deleteOntologyIndividual(ontologySource, selection.value.name),
      }),
    };
  }

  return { kind: 'unsupported' };
}

function valueMapPaths(
  bindingName: string,
  side: 'source' | 'target',
  field: 'toValueMap' | 'fromValueMap',
  end: RelationshipBindingEnd,
  individualName: string,
): string[] {
  return Object.entries(end[field] ?? {})
    .filter(([, mapped]) => mapped === individualName)
    .map(([sourceValue]) => `relationshipBindings.${bindingName}.${side}.${field}.${sourceValue}=${individualName}`);
}

export function individualValueMapPaths(bindingContent: string, individualName: string): string[] {
  if (!bindingContent.trim()) return [];
  return parseBinding(bindingContent).relationshipBindings.flatMap((binding) => [
    ...valueMapPaths(binding.name, 'source', 'fromValueMap', binding.source, individualName),
    ...valueMapPaths(binding.name, 'target', 'toValueMap', binding.target, individualName),
  ]);
}

export type DeletionImpactSectionKey =
  | 'relationships'
  | 'individuals'
  | 'classBindings'
  | 'relationshipBindings'
  | 'datasources'
  | 'mappings';

export type DeletionImpactSection = {
  key: DeletionImpactSectionKey;
  labelKey:
    | 'com_ui_ontology_cascade_impact_relationships'
    | 'com_ui_ontology_cascade_impact_individuals'
    | 'com_ui_ontology_cascade_impact_class_bindings'
    | 'com_ui_ontology_cascade_impact_relationship_bindings'
    | 'com_ui_ontology_cascade_impact_datasources'
    | 'com_ui_ontology_cascade_impact_mappings';
  items: string[];
};

const SECTION_ORDER: DeletionImpactSectionKey[] = [
  'relationships',
  'individuals',
  'classBindings',
  'relationshipBindings',
  'datasources',
  'mappings',
];

const SECTION_LABEL: Record<DeletionImpactSectionKey, DeletionImpactSection['labelKey']> = {
  relationships: 'com_ui_ontology_cascade_impact_relationships',
  individuals: 'com_ui_ontology_cascade_impact_individuals',
  classBindings: 'com_ui_ontology_cascade_impact_class_bindings',
  relationshipBindings: 'com_ui_ontology_cascade_impact_relationship_bindings',
  datasources: 'com_ui_ontology_cascade_impact_datasources',
  mappings: 'com_ui_ontology_cascade_impact_mappings',
};

/** Group raw impact paths into readable sections for the confirm dialog. */
export function groupOntologyDeletionImpact(lines: string[]): DeletionImpactSection[] {
  const buckets: Record<DeletionImpactSectionKey, string[]> = {
    relationships: [],
    individuals: [],
    classBindings: [],
    relationshipBindings: [],
    datasources: [],
    mappings: [],
  };

  for (const line of lines) {
    if (line.startsWith('relationships.')) {
      buckets.relationships.push(line.slice('relationships.'.length));
      continue;
    }
    if (line.startsWith('individuals.')) {
      buckets.individuals.push(line.slice('individuals.'.length));
      continue;
    }
    if (line.startsWith('classBindings.') && line.includes('.mappings.')) {
      buckets.mappings.push(line.slice('classBindings.'.length));
      continue;
    }
    if (line.startsWith('classBindings.')) {
      buckets.classBindings.push(line.slice('classBindings.'.length));
      continue;
    }
    if (line.startsWith('relationshipBindings.')) {
      buckets.relationshipBindings.push(line.slice('relationshipBindings.'.length));
      continue;
    }
    if (line.startsWith('datasources.')) {
      buckets.datasources.push(line.slice('datasources.'.length));
      continue;
    }
    buckets.mappings.push(line);
  }

  return SECTION_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    labelKey: SECTION_LABEL[key],
    items: buckets[key],
  }));
}

export function formatOntologyDeletionDescription(
  plan: Extract<OntologyDeletionPlan, { kind: 'confirm' }>,
  localize: (key: string) => string,
): string {
  const intro = localize(plan.introKey);
  const sections = groupOntologyDeletionImpact(plan.descriptionLines);
  if (sections.length > 0) {
    const body = sections
      .map((section) => {
        const heading = localize(section.labelKey);
        const items = section.items.map((item) => `• ${item}`).join('\n');
        return `${heading}\n${items}`;
      })
      .join('\n\n');
    return `${intro}\n\n${body}`;
  }
  if (plan.emptyMappingNote) {
    return `${intro}\n\n${localize('com_ui_ontology_delete_property_no_mapping')}`;
  }
  return intro;
}