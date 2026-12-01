/**
 * displayName 字段：schema 校验 + parser/model 支持（分步落地）。
 *
 * Port of $PY/tests/test_display_name.py.
 */
import { describe, expect, it } from 'vitest';
import { loadFixture, validateFixture } from './helpers.js';

describe('displayName', () => {
  it('displayName in top-level / class / relationship passes schema validation (0 errors)', () => {
    // display_name_schema_valid
    const report = validateFixture('valid_display_name.aol.yaml');
    expect(report.errorCount, report.formatText()).toBe(0);
  });

  it('parses displayName at the top level', () => {
    // parse_display_name_top_level
    const doc = loadFixture('valid_display_name.aol.yaml');
    expect(doc.displayName).toBe('企业资源计划本体');
  });

  it('parses displayName on a class', () => {
    // parse_display_name_class
    const doc = loadFixture('valid_display_name.aol.yaml');
    expect(doc.classes['PurchaseOrder'].displayName).toBe('采购订单');
  });

  it('parses displayName on a relationship', () => {
    // parse_display_name_relationship
    const doc = loadFixture('valid_display_name.aol.yaml');
    expect(doc.relationships['suppliedBy'].displayName).toBe('供货关系');
  });

  it('absent displayName is undefined (Python None)', () => {
    // parse_display_name_absent_is_none
    const doc = loadFixture('valid_display_name.aol.yaml');
    expect(doc.classes['Supplier'].displayName).toBeUndefined();
  });

  it('displayName inside a property constraint is a schema error (刻意不对称)', () => {
    // display_name_forbidden_in_property
    const report = validateFixture('invalid_display_name_in_property.yaml');
    expect(report.errorCount, report.formatText()).toBeGreaterThanOrEqual(1);
  });
});
