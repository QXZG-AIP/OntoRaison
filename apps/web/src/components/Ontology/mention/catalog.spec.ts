import { describe, expect, it } from 'vitest';
import { parseOntology } from '../model';
import {
  applyMentionReplacement,
  buildMentionCatalog,
  filterMentions,
  findActiveMention,
  resolveMentionLocale,
} from './catalog';

const model = parseOntology(`ontology: demo
version: "1"
classes:
  ProjectOwner:
    displayName: 项目负责人
    aliases: [PO]
    properties:
      name: { type: string }
    functions:
      assign:
        displayName: 分配
        description: d
        definition: def
  Bare:
    properties:
      code: { type: string }
metrics:
  headcount:
    displayName: 人数
    aliases: [HC]
    description: d
    guidance: g
    facts: [ProjectOwner]
`);

describe('resolveMentionLocale', () => {
  it('maps zh* to zh and others to en', () => {
    expect(resolveMentionLocale('zh-CN')).toBe('zh');
    expect(resolveMentionLocale('zh-Hans')).toBe('zh');
    expect(resolveMentionLocale('en-US')).toBe('en');
  });
});

describe('buildMentionCatalog', () => {
  it('builds property/metric/function inserts for zh', () => {
    const items = buildMentionCatalog(model, { locale: 'zh' });
    const prop = items.find((i) => i.id === 'property:ProjectOwner:name');
    expect(prop?.insertText).toBe('"项目负责人:name"');
    const bare = items.find((i) => i.id === 'property:Bare:code');
    expect(bare?.insertText).toBe('"Bare:code"');
    const metric = items.find((i) => i.kind === 'metric');
    expect(metric?.insertText).toBe('"指标:人数"');
    const fn = items.find((i) => i.kind === 'function');
    expect(fn?.insertText).toBe('"方法:分配"');
  });

  it('uses english prefixes for en locale', () => {
    const items = buildMentionCatalog(model, { locale: 'en' });
    expect(items.find((i) => i.kind === 'metric')?.insertText).toBe('"metric:人数"');
    expect(items.find((i) => i.kind === 'function')?.insertText).toBe('"method:分配"');
  });

  it('excludes the current metric or function', () => {
    const items = buildMentionCatalog(model, {
      locale: 'zh',
      exclude: { kind: 'metric', name: 'headcount' },
    });
    expect(items.some((i) => i.kind === 'metric' && i.id.includes('headcount'))).toBe(false);
    expect(items.some((i) => i.kind === 'function')).toBe(true);
  });
});

describe('findActiveMention', () => {
  it('uses the latest @ before the caret', () => {
    expect(findActiveMention('see @a and @bc', 14)).toEqual({ start: 11, query: 'bc' });
    expect(findActiveMention('x@y', 1)).toBeNull();
  });
});

describe('filterMentions', () => {
  it('ranks exact matches before prefix and substring', () => {
    const items = buildMentionCatalog(model, { locale: 'zh' });
    const ranked = filterMentions(items, 'HC');
    expect(ranked[0]?.kind).toBe('metric');
    const byName = filterMentions(items, 'name');
    expect(byName.some((i) => i.id === 'property:ProjectOwner:name')).toBe(true);
  });
});

describe('applyMentionReplacement', () => {
  it('replaces from @ through caret with insertText', () => {
    expect(applyMentionReplacement('ref @na', 7, '"项目负责人:name"')).toEqual({
      text: 'ref "项目负责人:name"',
      caret: 16,
    });
  });
});
