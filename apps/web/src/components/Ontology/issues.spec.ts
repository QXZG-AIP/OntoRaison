import { describe, expect, it } from 'vitest';
import en from '../../locales/en/translation.json';
import zh from '../../locales/zh-Hans/translation.json';
import {
  formatLocatedIssue,
  localizeOntologyApiError,
  localizeOntologyIssue,
} from './issues';

const localize = (key: string, options?: Record<string, string | number>): string =>
  options ? `${key}:${JSON.stringify(options)}` : key;

const translateWith = (dict: Record<string, string>) =>
  (key: string, params?: Record<string, string | number>) =>
    (dict[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));

describe('localizeOntologyApiError', () => {
  it('reports a duplicate ontology name as a name conflict', () => {
    expect(
      localizeOntologyApiError(
        localize,
        {
          response: {
            data: { code: 'CONFLICT', message: 'An ontology named “2” already exists.' },
          },
        },
        'com_ui_ontology_create_error',
      ),
    ).toBe('com_ui_ontology_api_conflict_display_name:{"name":"2"}');
  });

  it('keeps slug conflicts on the slug message', () => {
    expect(
      localizeOntologyApiError(
        localize,
        {
          response: {
            data: { code: 'CONFLICT', message: 'Ontology slug “demo” already exists.' },
          },
        },
        'com_ui_ontology_create_error',
      ),
    ).toBe('com_ui_ontology_api_conflict_slug:{"slug":"demo"}');
  });
});

describe('localizeOntologyIssue', () => {
  it('maps the duplicate name message outside the API error wrapper as well', () => {
    expect(localizeOntologyIssue(localize, 'An ontology named “2” already exists.')).toBe(
      'com_ui_ontology_api_conflict_display_name:{"name":"2"}',
    );
  });

  it('maps AJV enum wording to a locale key', () => {
    expect(localizeOntologyIssue(localize, 'must be equal to one of the allowed values')).toBe(
      'com_ui_ontology_issue_schema_enum',
    );
  });

  it('turns a REST schema path prefix into named identifier guidance', () => {
    expect(
      localizeOntologyIssue(
        localize,
        'classes: must match pattern "^[A-Za-z_][A-Za-z0-9_-]*$"',
      ),
    ).toBe(
      'com_ui_ontology_issue_with_label:{"label":"com_ui_ontology_entity_class","detail":"com_ui_ontology_identifier_invalid"}',
    );
    expect(
      localizeOntologyIssue(
        localize,
        'classes.Order.properties.code: must match pattern "^[A-Za-z_][A-Za-z0-9_-]*$"',
      ),
    ).toBe(
      'com_ui_ontology_issue_with_target:{"label":"com_ui_ontology_entity_property","name":"Order.code","detail":"com_ui_ontology_identifier_invalid"}',
    );
  });

  it('keeps the module-name rule for a prefixed ontology path', () => {
    expect(
      localizeOntologyIssue(
        localize,
        'ontology: must match pattern "^[A-Za-z_][A-Za-z0-9_.-]*$"',
      ),
    ).toBe(
      'com_ui_ontology_issue_with_label:{"label":"com_ui_ontology_entity_ontology","detail":"com_ui_ontology_module_name_invalid"}',
    );
  });

  it('maps aol-validator single-quoted metric fact messages', () => {
    expect(
      localizeOntologyIssue(
        localize,
        "Metric 'BadMetric' fact 'MissingClass' does not reference a declared class.",
      ),
    ).toBe(
      'com_ui_ontology_issue_metric_fact_undefined:{"name":"BadMetric","ref":"MissingClass"}',
    );
  });
});

describe('formatLocatedIssue', () => {
  it.each([['en', en, 'Choose'], ['zh', zh, '请选择']] as const)(
    'keeps the exact field and allowed values in %s',
    (_language, dict, action) => {
      const translate = (key: string, params?: Record<string, string | number>) =>
        ((dict as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g,
          (_, name: string) => String(params?.[name] ?? ''));
      const message = formatLocatedIssue(translate, {
        severity: 'error', targetKind: 'property', targetName: 'amount', ownerClass: 'Order',
        message: 'must be equal to one of the allowed values', ruleId: 'SCHEMA',
        diagnostic: {
          path: ['classes', 'Order', 'properties', 'amount', 'type'],
          keyword: 'enum', params: { actual: 'decimal', allowedValues: ['number', 'integer'] },
        },
      });
      for (const part of ['classes.Order.properties.amount.type', 'decimal', 'number', 'integer', action]) {
        expect(message).toContain(part);
      }
    },
  );

  it('shows a named property enum error in summaries', () => {
    expect(
      formatLocatedIssue(
        localize,
        {
          severity: 'error',
          targetKind: 'property',
          targetName: 'name',
          ownerClass: 'Device',
          classTab: 'properties',
          message: 'must be equal to one of the allowed values',
        },
        { includeTarget: true },
      ),
    ).toBe('com_ui_ontology_issue_schema_enum_property:{"name":"name"}');
  });

  it('keeps the short enum wording on the property row', () => {
    expect(
      formatLocatedIssue(
        localize,
        {
          severity: 'error',
          targetKind: 'property',
          targetName: 'name',
          ownerClass: 'Device',
          classTab: 'properties',
          message: 'must be equal to one of the allowed values',
        },
        { includeTarget: false },
      ),
    ).toBe('com_ui_ontology_issue_schema_enum');
  });

  it('anchors B34 on the value map and names the undeclared individual', () => {
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'individual',
        targetName: 'Ghost',
        message: '',
        ruleId: 'B34',
        context: {
          relationship: 'categorized',
          side: 'target',
          source_value: 'p',
          individual: 'Ghost',
        },
      }),
    ).toBe(
      'relationshipBindings.categorized.target.toValueMap: com_ui_ontology_diagnostic_reference:{"ref":"Ghost"}',
    );
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'individual',
        targetName: 'Ghost',
        message: '',
        ruleId: 'B34',
        context: {
          relationship: 'categorized',
          side: 'source',
          source_value: 'p',
          individual: 'Ghost',
        },
      }),
    ).toContain('relationshipBindings.categorized.source.fromValueMap');
  });

  it('anchors B36 on the value-map endpoint and lists its problems', () => {
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'relationship',
        targetName: 'categorized',
        message: '',
        ruleId: 'B36',
        context: {
          relationship: 'categorized',
          side: 'target',
          problems: ['must not declare joinOn', 'keys must be a single column'],
        },
      }),
    ).toBe(
      'relationshipBindings.categorized.target: com_ui_ontology_diagnostic_value_map_keys:{"problems":"must not declare joinOn; keys must be a single column"}',
    );
  });

  it('anchors bridge or dual value-map B36 on the relationship binding', () => {
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'relationship',
        targetName: 'categorized',
        message: '',
        ruleId: 'B36',
        context: { relationship: 'categorized' },
      }),
    ).toBe('relationshipBindings.categorized: com_ui_ontology_diagnostic_value_map_mode');
  });

  it('anchors B37 on the class binding primary key', () => {
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'individual',
        targetName: 'Main',
        message: '',
        ruleId: 'B37',
        context: { individual: 'Main', class: 'Warehouse', primary: ['id', 'code'] },
      }),
    ).toBe(
      'classBindings.Warehouse.keys.primary: com_ui_ontology_diagnostic_individual_composite_key:{"individual":"Main","keys":"id, code"}',
    );
  });

  it('renders R62 with separation guidance instead of the spelling hint', () => {
    const message = formatLocatedIssue(translateWith(en), {
      severity: 'error',
      targetKind: 'metric',
      targetName: 'sales',
      message: '',
      ruleId: 'R62',
      context: { metric: 'sales', ref: 'Order.orderDate', field: 'dimensions' },
    });
    expect(message).toBe(
      'metrics.sales.dimensions: Dimension “Order.orderDate” is a date/datetime property; move it to timeDimensions.',
    );
    expect(message).not.toContain('Check its spelling');
  });

  it('renders R61 with time-dimension reference wording', () => {
    const message = formatLocatedIssue(translateWith(en), {
      severity: 'error',
      targetKind: 'metric',
      targetName: 'sales',
      message: '',
      ruleId: 'R61',
      context: { metric: 'sales', ref: 'Order.createdAt', field: 'timeDimensions' },
    });
    expect(message).toBe(
      'metrics.sales.timeDimensions: Time dimension “Order.createdAt” must reference a declared date/datetime data property. Check the class, property name and its type.',
    );
  });

  it('renders R56 with the time-dimension scope wording when field is timeDimensions', () => {
    const issue = {
      severity: 'error' as const,
      targetKind: 'metric' as const,
      targetName: 'derived',
      message: '',
      ruleId: 'R56',
      context: {
        metric: 'derived',
        ref: 'Order.orderDate',
        field: 'timeDimensions',
        allowed: ['Order.startDate'],
      },
    };
    expect(formatLocatedIssue(translateWith(en), issue)).toBe(
      'metrics.derived.timeDimensions: Time dimension “Order.orderDate” is outside the facts or declared dependencies. Use a time dimension available to this metric.',
    );
    expect(
      formatLocatedIssue(localize, {
        ...issue,
        context: { metric: 'derived', ref: 'Order', allowed: ['Line'] },
      }),
    ).toBe('metrics.derived.dimensions: com_ui_ontology_diagnostic_metric_scope:{"ref":"Order"}');
  });

  it('keeps the R60 violation reason instead of the generic fallback', () => {
    expect(
      formatLocatedIssue(localize, {
        severity: 'error',
        targetKind: 'individual',
        targetName: 'Pending',
        message: '',
        ruleId: 'R60',
        context: {
          individual: 'Pending',
          property: 'code',
          reason: "value 'x' not in enum values ['a', 'b']",
        },
      }),
    ).toBe(
      `individuals.Pending.properties.code: com_ui_ontology_diagnostic_individual_value:{"reason":"value 'x' not in enum values ['a', 'b']"}`,
    );
  });

  it.each([['en', en], ['zh', zh]] as const)(
    'defines the time-dimension diagnostics in %s',
    (_language, dict) => {
      for (const key of [
        'com_ui_ontology_diagnostic_time_dimension_reference',
        'com_ui_ontology_diagnostic_time_dimension_separation',
        'com_ui_ontology_diagnostic_metric_time_scope',
      ]) {
        expect((dict as Record<string, string>)[key]).toBeTruthy();
      }
    },
  );

  it.each([['en', en], ['zh', zh]] as const)(
    'defines the individual and value-map diagnostics in %s',
    (_language, dict) => {
      for (const key of [
        'com_ui_ontology_diagnostic_value_map_mode',
        'com_ui_ontology_diagnostic_value_map_keys',
        'com_ui_ontology_diagnostic_individual_composite_key',
        'com_ui_ontology_diagnostic_individual_value',
      ]) {
        expect((dict as Record<string, string>)[key]).toBeTruthy();
      }
    },
  );
});
