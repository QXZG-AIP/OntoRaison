import type { ClassTab, FindingLike, IssueSeverity, LocatedIssue } from './types';

function asSeverity(value: string): IssueSeverity {
  return value === 'warning' ? 'warning' : 'error';
}

function str(context: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = context?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function fromSchemaKey(key: string): LocatedIssue | null {
  const parts = key.split('.').filter(Boolean);
  if (parts.length === 0 || key === '(root)') {
    return null;
  }
  const [section, name] = parts;
  if (!name) {
    return null;
  }
  if (section === 'classes') {
    if (parts[2] === 'properties' && parts[3]) {
      return {
        severity: 'error',
        targetKind: 'property',
        targetName: parts[3],
        ownerClass: name,
        classTab: 'properties',
        message: '',
      };
    }
    if (parts[2] === 'functions' && parts[3]) {
      return {
        severity: 'error',
        targetKind: 'function',
        targetName: parts[3],
        ownerClass: name,
        classTab: 'functions',
        message: '',
      };
    }
    return {
      severity: 'error',
      targetKind: 'class',
      targetName: name,
      classTab: 'basic',
      message: '',
    };
  }
  if (section === 'metrics') {
    return {
      severity: 'error',
      targetKind: 'metric',
      targetName: name,
      classTab: 'metrics',
      message: '',
    };
  }
  if (section === 'standards') {
    return {
      severity: 'error',
      targetKind: 'standard',
      targetName: name,
      message: '',
    };
  }
  if (section === 'individuals') {
    return {
      severity: 'error',
      targetKind: 'individual',
      targetName: name,
      message: '',
    };
  }
  if (section === 'relationships') {
    return {
      severity: 'error',
      targetKind: 'relationship',
      targetName: name,
      classTab: 'relationships',
      message: '',
    };
  }
  return null;
}

function orphan(finding: FindingLike): LocatedIssue {
  return {
    severity: asSeverity(String(finding.severity)),
    targetKind: 'ontology',
    targetName: '',
    message: finding.message,
    ruleId: finding.ruleId,
    diagnostic: finding.diagnostic,
    context: finding.context,
    document: finding.location?.filePath,
  };
}

/** Map one validator Finding to a UI-located issue. */
export function locateFinding(finding: FindingLike): LocatedIssue {
  const context = finding.context ?? {};
  const severity = asSeverity(String(finding.severity));
  const base = {
    severity,
    message: finding.message,
    ruleId: finding.ruleId,
    diagnostic: finding.diagnostic,
    context: finding.context,
    document: finding.location?.filePath,
  };

  const metric = str(context, 'metric');
  if (metric) {
    return { ...base, targetKind: 'metric', targetName: metric, classTab: 'metrics' };
  }

  const individual = str(context, 'individual');
  if (individual) {
    return { ...base, targetKind: 'individual', targetName: individual };
  }

  const relationship = str(context, 'relationship');
  if (relationship) {
    return {
      ...base,
      targetKind: 'relationship',
      targetName: relationship,
      classTab: 'relationships' satisfies ClassTab,
    };
  }

  const className = str(context, 'class') ?? str(context, 'class_name');
  const property = str(context, 'property');
  if (className && property) {
    return {
      ...base,
      targetKind: 'property',
      targetName: property,
      ownerClass: className,
      classTab: 'properties',
    };
  }
  if (className) {
    return {
      ...base,
      targetKind: 'class',
      targetName: className,
      classTab: 'basic',
    };
  }

  const section = str(context, 'section');
  const name = str(context, 'name');
  if (section === 'classes' && name) {
    return { ...base, targetKind: 'class', targetName: name, classTab: 'basic' };
  }
  if (section === 'relationships' && name) {
    return {
      ...base,
      targetKind: 'relationship',
      targetName: name,
      classTab: 'relationships',
    };
  }
  if (section === 'metrics' && name) {
    return { ...base, targetKind: 'metric', targetName: name, classTab: 'metrics' };
  }
  if (section === 'standards' && name) {
    return { ...base, targetKind: 'standard', targetName: name };
  }
  if (section === 'individuals' && name) {
    return { ...base, targetKind: 'individual', targetName: name };
  }

  const schemaKey = finding.diagnostic?.path.join('.') || finding.location?.key;
  if (typeof schemaKey === 'string' && schemaKey.length > 0) {
    if (schemaKey === '(root)') {
      return orphan(finding);
    }
    const fromKey = fromSchemaKey(schemaKey);
    if (fromKey) {
      return { ...fromKey, ...base, message: finding.message };
    }
  }

  return orphan(finding);
}

export function locateFindings(findings: FindingLike[]): LocatedIssue[] {
  return findings.map(locateFinding);
}
