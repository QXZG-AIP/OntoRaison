/**
 * aliases 字段：schema 校验 + parser/model 支持 + 别名不可作引用名。
 *
 * Port of $PY/tests/test_aliases.py. The tests drive `tests/fixtures` files
 * directly (`validateFixture` / `loadFixture` mirror Python's
 * `validate(str(FIXTURES_DIR / ...))` / `load_aol_file`).
 */
import { describe, expect, it } from 'vitest';
import { loadFixture, validateFixture } from './helpers.js';

/** `f.context.get("schema_path", "")` — SCHEMA findings carry it, others don't. */
function schemaPath(f: { context: Record<string, unknown> }): string {
  return (f.context['schema_path'] as string) ?? '';
}

describe('aliases', () => {
  it('passes structural validation when present on class and metric', () => {
    // test_aliases_schema_valid — aliases 出现在类与指标两处时，结构校验应通过（0 错误）。
    const report = validateFixture('valid_aliases.aol.yaml');
    expect(report.errorCount, report.formatText()).toBe(0);
  });

  it('rejects an empty aliases array', () => {
    // test_aliases_empty_array_rejected — 只有「不写」和「至少一项」两态。
    const report = validateFixture('invalid_aliases_empty.yaml');
    expect(report.errorCount, report.formatText()).toBeGreaterThanOrEqual(1);
  });

  it('rejects a blank alias item via minLength', () => {
    // test_aliases_blank_item_rejected — 钉 `aliases` 元素的 `minLength`。
    const report = validateFixture('invalid_aliases_blank_item.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    const hits = report.allFindings.filter((f) => schemaPath(f).includes('aliases'));
    expect(hits).toHaveLength(1);
    expect(schemaPath(hits[0]).endsWith('aliases[0]')).toBe(true);
    expect(hits[0].context['validator']).toBe('minLength');
  });

  it('rejects a duplicate alias item via uniqueItems', () => {
    // test_aliases_duplicate_item_rejected — 钉 `aliases` 数组的 `uniqueItems`。
    const report = validateFixture('invalid_aliases_duplicate.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    const hits = report.allFindings.filter((f) => schemaPath(f).includes('aliases'));
    expect(hits).toHaveLength(1);
    expect(schemaPath(hits[0]).endsWith('aliases')).toBe(true);
    expect(hits[0].context['validator']).toBe('uniqueItems');
  });

  it('rejects aliases outside class and metric positions', () => {
    // test_aliases_rejected_outside_class_and_metric — 刻意的不对称。
    const report = validateFixture('invalid_aliases_wrong_place.yaml');
    expect(report.errorCount, report.formatText()).toBeGreaterThanOrEqual(4);
  });

  it('parses class aliases', () => {
    // test_parse_class_aliases
    const doc = loadFixture('valid_aliases.aol.yaml');
    expect(doc.classes['PurchaseOrder'].aliases).toEqual(['采购单', 'PO']);
  });

  it('parses metric aliases', () => {
    // test_parse_metric_aliases
    const doc = loadFixture('valid_aliases.aol.yaml');
    expect(doc.metrics['standardSalesVolume'].aliases).toEqual(['标销', '标准销售量']);
  });

  it('defaults absent aliases to an empty list', () => {
    // test_parse_aliases_absent_is_empty_list — 未声明 aliases → 空列表（不是 None）。
    const doc = loadFixture('valid_aliases.aol.yaml');
    expect(doc.classes['Supplier'].aliases).toEqual([]);
    expect(doc.metrics['rawSalesVolume'].aliases).toEqual([]);
  });

  it('refuses an alias used as a reference name (semantic layer)', () => {
    // test_alias_is_not_a_valid_reference — 四个引用位 R53 / R54 / R55 / R58 全钉；
    // 夹具整体 schema-clean，拒绝来自语义层而非结构层。
    const report = validateFixture('invalid_alias_as_reference.yaml');
    const text = report.formatText();
    expect(text).not.toContain('SCHEMA');
    expect(text).toContain('R53');
    expect(text).toContain('R54');
    expect(text).toContain('R55');
    expect(text).toContain('R58');
    expect(report.errorCount).toBeGreaterThanOrEqual(4);
  });

  it('refuses a non-ascii alias used as a reference name (schema layer)', () => {
    // test_nonascii_alias_is_not_a_valid_reference — schema 短路语义检查，
    // 断言 SCHEMA 错误而不是 R53 / R58，不用 continueOnSchemaErrors 绕过。
    const report = validateFixture('invalid_alias_nonascii_reference.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    expect(text).toContain('SCHEMA');
    const paths = report.allFindings.map(schemaPath);
    expect(paths.every((p) => p.includes('.facts[') || p.includes('.judgedBy['))).toBe(true);
    expect(paths.some((p) => p.includes('aliases'))).toBe(false);
  });

  it('allows the same alias shared across terms', () => {
    // test_alias_may_be_shared_across_terms — 别名不进 R10 命名空间。
    const report = validateFixture('valid_aliases_shared.aol.yaml');
    expect(report.errorCount, report.formatText()).toBe(0);
    expect(report.warningCount, report.formatText()).toBe(0);
    const doc = loadFixture('valid_aliases_shared.aol.yaml');
    expect(doc.metrics['standardSalesVolume'].aliases).toEqual(['标销', '销量']);
    expect(doc.metrics['rawSalesVolume'].aliases).toEqual(['销量']);
  });
});
