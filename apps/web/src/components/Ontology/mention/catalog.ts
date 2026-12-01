import type { OntologyClass, OntologyModel } from '../model';

export type MentionKind = 'property' | 'metric' | 'function';

export type MentionLocale = 'zh' | 'en';

export type MentionExclude = { kind: 'metric' | 'function'; name: string };

export type MentionItem = {
  id: string;
  kind: MentionKind;
  label: string;
  secondary?: string;
  searchText: string[];
  insertText: string;
};

const KIND_ORDER: Record<MentionKind, number> = {
  property: 0,
  metric: 1,
  function: 2,
};

export function resolveMentionLocale(language: string): MentionLocale {
  return language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function displayOrName(displayName: string | undefined, name: string): string {
  const trimmed = (displayName ?? '').trim();
  return trimmed || name;
}

function classDisplay(owner: OntologyClass | undefined, ownerName: string): string {
  if (!owner) {
    return ownerName;
  }
  return displayOrName(owner.displayName, owner.name);
}

function quoted(value: string): string {
  return `"${value}"`;
}

function compareItems(left: MentionItem, right: MentionItem): number {
  const kindDiff = KIND_ORDER[left.kind] - KIND_ORDER[right.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }
  return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
}

export function buildMentionCatalog(
  model: OntologyModel,
  options?: { exclude?: MentionExclude; locale?: MentionLocale },
): MentionItem[] {
  const locale = options?.locale ?? 'en';
  const exclude = options?.exclude;
  const classByName = new Map(model.classes.map((item) => [item.name, item]));
  const items: MentionItem[] = [];

  for (const property of model.properties) {
    const owner = classByName.get(property.owner);
    const classLabel = classDisplay(owner, property.owner);
    const label = `${classLabel}:${property.name}`;
    const searchText = [
      property.name,
      property.owner,
      owner?.displayName ?? '',
      ...(owner?.aliases ?? []),
      label,
    ].filter(Boolean);
    items.push({
      id: property.id || `property:${property.owner}:${property.name}`,
      kind: 'property',
      label,
      secondary: 'property',
      searchText,
      insertText: quoted(label),
    });
  }

  for (const metric of model.metrics) {
    if (exclude?.kind === 'metric' && exclude.name === metric.name) {
      continue;
    }
    const display = displayOrName(metric.displayName, metric.name);
    const prefix = locale === 'zh' ? '指标' : 'metric';
    const searchText = [metric.name, metric.displayName ?? '', ...(metric.aliases ?? []), display].filter(
      Boolean,
    );
    items.push({
      id: metric.id || `metric:${metric.name}`,
      kind: 'metric',
      label: display,
      secondary: 'metric',
      searchText,
      insertText: quoted(`${prefix}:${display}`),
    });
  }

  for (const fn of model.functions) {
    if (exclude?.kind === 'function' && exclude.name === fn.name) {
      continue;
    }
    const display = displayOrName(fn.displayName, fn.name);
    const prefix = locale === 'zh' ? '方法' : 'method';
    const searchText = [fn.name, fn.displayName ?? '', fn.owner, display].filter(Boolean);
    items.push({
      id: fn.id || `function:${fn.owner}:${fn.name}`,
      kind: 'function',
      label: display,
      secondary: 'function',
      searchText,
      insertText: quoted(`${prefix}:${display}`),
    });
  }

  return items.sort(compareItems);
}

export function findActiveMention(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, safeCaret);
  const start = before.lastIndexOf('@');
  if (start < 0) {
    return null;
  }
  return { start, query: text.slice(start + 1, safeCaret) };
}

function matchRank(item: MentionItem, queryLower: string): number {
  let best = 3;
  for (const raw of item.searchText) {
    const value = raw.toLowerCase();
    if (value === queryLower) {
      return 0;
    }
    if (value.startsWith(queryLower)) {
      best = Math.min(best, 1);
    } else if (value.includes(queryLower)) {
      best = Math.min(best, 2);
    }
  }
  return best;
}

export function filterMentions(
  items: readonly MentionItem[],
  query: string,
  limit = 50,
): MentionItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return items.slice(0, limit);
  }
  const queryLower = trimmed.toLowerCase();
  const ranked = items
    .map((item) => ({ item, rank: matchRank(item, queryLower) }))
    .filter((entry) => entry.rank < 3)
    .sort((left, right) => {
      if (left.rank !== right.rank) {
        return left.rank - right.rank;
      }
      return compareItems(left.item, right.item);
    })
    .map((entry) => entry.item);
  return ranked.slice(0, limit);
}

export function applyMentionReplacement(
  text: string,
  caret: number,
  insertText: string,
): { text: string; caret: number } | null {
  const active = findActiveMention(text, caret);
  if (!active) {
    return null;
  }
  const next = `${text.slice(0, active.start)}${insertText}${text.slice(caret)}`;
  return { text: next, caret: active.start + insertText.length };
}
