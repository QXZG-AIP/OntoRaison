/**
 * Tests for class functions schema and validation.
 *
 * Port of $PY/tests/test_functions.py.
 *
 * Engine note (M6/M13): the Python original drives the bundled ontology JSON
 * Schema through jsonschema's Draft202012Validator; this port uses the
 * bundled-schema SchemaValidator (ajv) over the same documents. Structural
 * assertions (error counts, message substrings) are value-for-value; the
 * `methods`-substring disjunction survives because ajv's additionalProperties
 * message contains `additional`.
 *
 * `tmp_path` + `validate(str(path))` becomes `validateContent(content,
 * { filePath: 'test.aol.yaml' })` and `load_aol_file` becomes
 * `parseAolContent` — the TS in-memory twin of the file path (M8 memory API).
 */
import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/index.js';
import { parseAolContent } from '../src/parser.js';
import { SchemaValidator } from '../src/schemaValidator.js';

const validator = new SchemaValidator(); // bundled aol.schema.json

describe('functions schema', () => {
  it('accepts a valid class functions block', () => {
    // schema_accepts_valid_functions
    const doc = {
      ontology: 'test.functions',
      classes: {
        Line: {
          functions: {
            get_top_takt_problems: {
              displayName: '获取产线top k问题',
              description: '描述说明',
              definition: '# Markdown 定义\nget_top_takt_problems() -> [Group]',
            },
          },
        },
      },
    };
    expect(validator.validate(doc, '<inline>')).toEqual([]);
  });

  it('rejects the legacy methods block', () => {
    // schema_rejects_legacy_methods
    const doc = {
      ontology: 'test.legacy',
      classes: {
        Line: {
          methods: {
            get_throughput: {
              description: 'old method',
              output: { type: 'integer' },
            },
          },
        },
      },
    };
    const findings = validator.validate(doc, '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    expect(
      findings.some((f) => f.message.includes('methods') || f.message.includes('additional')),
    ).toBe(true);
  });

  it('rejects a function missing required fields', () => {
    // schema_rejects_function_missing_required_fields
    const doc = {
      ontology: 'test.missing_fields',
      classes: {
        Line: {
          functions: {
            incomplete_func: {
              displayName: '仅有显示名',
              // 缺失 description 与 definition
            },
          },
        },
      },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects an empty function displayName', () => {
    // schema_rejects_empty_display_name
    const doc = {
      ontology: 'test.empty_display_name',
      classes: {
        Line: {
          functions: {
            bad_func: {
              displayName: '',
              description: 'desc',
              definition: 'def',
            },
          },
        },
      },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('validator parses class functions end-to-end', () => {
    // validator_parses_functions
    const yamlContent = `
ontology: test.parsing
classes:
  Line:
    functions:
      calc_yield:
        displayName: 计算产量
        description: 产线班次好品总数
        definition: |
          # 函数接口
          calc_yield(shift: string) -> integer
`;
    const report = validateContent(yamlContent, { filePath: 'test.aol.yaml' });
    expect(report.errorCount).toBe(0);

    const doc = parseAolContent(yamlContent, 'test.aol.yaml');
    const lineCls = doc.classes['Line'];
    expect('calc_yield' in lineCls.functions).toBe(true);
    const fdef = lineCls.functions['calc_yield'];
    expect(fdef.displayName).toBe('计算产量');
    expect(fdef.description).toBe('产线班次好品总数');
    expect(fdef.definition).toContain('# 函数接口');
  });
});
