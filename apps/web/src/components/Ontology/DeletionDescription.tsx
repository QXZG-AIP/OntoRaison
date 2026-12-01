import {
  groupOntologyDeletionImpact,
  type OntologyDeletionPlan,
} from './deletionCascade';

type Localize = (key: string) => string;

type OntologyDeletionDescriptionProps = {
  plan: Extract<OntologyDeletionPlan, { kind: 'confirm' }>;
  localize: Localize;
};

/** Structured cascade-delete copy: intro + grouped scroll-safe impact lists. */
export default function OntologyDeletionDescription({
  plan,
  localize,
}: OntologyDeletionDescriptionProps) {
  const sections = groupOntologyDeletionImpact(plan.descriptionLines);

  return (
    <div className="space-y-3">
      <p className="leading-5">{localize(plan.introKey)}</p>
      {sections.length > 0 ? (
        <div className="space-y-3 rounded-md border border-border-light bg-surface-secondary/40 px-3 py-2">
          {sections.map((section) => (
            <div key={section.key} className="min-w-0">
              <p className="mb-1 text-xs font-medium text-text-secondary">
                {localize(section.labelKey)}
              </p>
              <ul className="m-0 list-disc space-y-1 pl-4">
                {section.items.map((item) => (
                  <li
                    key={`${section.key}:${item}`}
                    className="break-all font-mono text-xs leading-5 text-text-primary"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      {plan.emptyMappingNote ? (
        <p className="text-xs leading-5 text-text-secondary">
          {localize('com_ui_ontology_delete_property_no_mapping')}
        </p>
      ) : null}
    </div>
  );
}
