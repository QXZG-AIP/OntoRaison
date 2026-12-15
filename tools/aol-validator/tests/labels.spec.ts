/**
 * labels 字段：schema 校验（四类术语）+ parser/model 支持 + 标签不可作引用名。
 *
 * Port of $PY/tests/test_labels.py. The tests drive `tests/fixtures` files
 * directly (`validateFixture` / `loadFixture` mirror Python's
 * `validate(str(FIXTURES_DIR / ...))` / `load_aol_file`).
 */
import { describe, expect, it } from 'vitest';
import { loadFixture, validateFixture } from './helpers.js';

/** `f.context.get("schema_path", "")` — SCHEMA findings carry it, others don't. */
function schemaPath(f: { context: Record<string, unknown> }): string {
  return (f.context['schema_path'] as string) ?? '';
}

describe('labels', () => {
  it('passes structural validation on all four term kinds', () => {
    // test_labels_schema_valid — labels 出现在类 / 关系 / 指标 / 标准四处时，结构校验应通过（0 错误）。
    const report = validateFixture('valid_labels.aol.yaml');
    expect(report.errorCount, report.formatText()).toBe(0);
  });

  it('rejects an empty labels array', () => {
    // test_labels_empty_array_rejected — 只有「不写」和「至少一项」两态。
    const report = validateFixture('invalid_labels_empty.yaml');
    expect(report.errorCount, report.formatText()).toBeGreaterThanOrEqual(1);
  });

  it('rejects a blank label item via minLength', () => {
    // test_labels_blank_item_rejected — 钉 `labels` 元素的 `minLength`。
    const report = validateFixture('invalid_labels_blank_item.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    const hits = report.allFindings.filter((f) => schemaPath(f).includes('labels'));
    expect(hits).toHaveLength(1);
    expect(schemaPath(hits[0]).endsWith('labels[0]')).toBe(true);
    expect(hits[0].context['validator']).toBe('minLength');
  });

  it('rejects a duplicate label item via uniqueItems', () => {
    // test_labels_duplicate_item_rejected — 钉 `labels` 数组的 `uniqueItems`。
    const report = validateFixture('invalid_labels_duplicate.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    const hits = report.allFindings.filter((f) => schemaPath(f).includes('labels'));
    expect(hits).toHaveLength(1);
    expect(schemaPath(hits[0]).endsWith('labels')).toBe(true);
    expect(hits[0].context['validator']).toBe('uniqueItems');
  });

  it('rejects labels outside the four term positions', () => {
    // test_labels_rejected_outside_four_terms — 顶层 / 函数定义 / 属性约束里的
    // labels 一律报未知属性（刻意的不对称）。
    const report = validateFixture('invalid_labels_wrong_place.yaml');
    expect(report.errorCount, report.formatText()).toBeGreaterThanOrEqual(3);
  });

  it('parses class labels', () => {
    // test_parse_class_labels
    const doc = loadFixture('valid_labels.aol.yaml');
    expect(doc.classes['Product'].labels).toEqual(['商品']);
  });

  it('parses relationship labels', () => {
    // test_parse_relationship_labels
    const doc = loadFixture('valid_labels.aol.yaml');
    expect(doc.relationships['paidVia'].labels).toEqual(['支付']);
  });

  it('parses metric labels', () => {
    // test_parse_metric_labels
    const doc = loadFixture('valid_labels.aol.yaml');
    expect(doc.metrics['paymentSuccessRate'].labels).toEqual(['支付']);
  });

  it('parses standard labels', () => {
    // test_parse_standard_labels
    const doc = loadFixture('valid_labels.aol.yaml');
    expect(doc.standards['paymentHealthLine'].labels).toEqual(['支付']);
  });

  it('defaults absent labels to an empty list', () => {
    // test_parse_labels_absent_is_empty_list — 未声明 labels → 空列表（不是 None）。
    const doc = loadFixture('valid_labels.aol.yaml');
    expect(doc.classes['PaymentOrder'].labels).toEqual([]);
  });

  it('refuses a label used as a reference name (semantic layer)', () => {
    // test_label_is_not_a_valid_reference — 标签值即便形如合法术语名，写在引用位置
    // 仍被语义规则拒绝（R53 facts / R58 judgedBy）；夹具整体 schema-clean。
    const report = validateFixture('invalid_label_as_reference.yaml');
    const text = report.formatText();
    expect(text).not.toContain('SCHEMA');
    expect(text).toContain('R53');
    expect(text).toContain('R58');
    expect(report.errorCount).toBeGreaterThanOrEqual(2);
  });

  it('refuses a non-ascii label used as a reference name (schema layer)', () => {
    // test_nonascii_label_is_not_a_valid_reference — schema 短路语义检查，
    // 断言 SCHEMA 错误而不是 R53 / R58，不用 continueOnSchemaErrors 绕过。
    const report = validateFixture('invalid_label_nonascii_reference.yaml');
    const text = report.formatText();
    expect(report.errorCount, text).toBeGreaterThanOrEqual(1);
    expect(text).toContain('SCHEMA');
    const paths = report.allFindings.map(schemaPath);
    expect(paths.every((p) => p.includes('.facts[') || p.includes('.judgedBy['))).toBe(true);
    expect(paths.some((p) => p.includes('labels'))).toBe(false);
  });

  it('allows the same label shared across all four term kinds', () => {
    // test_label_may_be_shared_across_terms — 标签不进 R10 命名空间（设计决策 2）。
    const report = validateFixture('valid_labels_shared.aol.yaml');
    expect(report.errorCount, report.formatText()).toBe(0);
    expect(report.warningCount, report.formatText()).toBe(0);
    const doc = loadFixture('valid_labels_shared.aol.yaml');
    expect(doc.classes['PaymentMethod'].labels).toEqual(['支付']);
    expect(doc.relationships['paidVia'].labels).toEqual(['支付']);
    expect(doc.metrics['paymentSuccessRate'].labels).toEqual(['支付']);
    expect(doc.standards['paymentHealthLine'].labels).toEqual(['支付']);
  });
});
