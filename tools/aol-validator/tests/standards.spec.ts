/**
 * Tests for the top-level standards registry and metric judgedBy references.
 *
 * Port of $PY/tests/test_standards.py.
 *
 * Engine note (M6/M13): the Python original drives the bundled ontology JSON
 * Schema through jsonschema's Draft202012Validator; this port uses the
 * bundled-schema SchemaValidator (ajv) over the same documents — only error
 * presence/absence is asserted, never message text. `tmp_path` +
 * `load_aol_file`/`validate` become `parseAolContent`/`validateContent`
 * (M8 memory API).
 */
import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/index.js';
import { parseAolContent } from '../src/parser.js';
import { SchemaValidator } from '../src/schemaValidator.js';

const validator = new SchemaValidator(); // bundled aol.schema.json

const GRADE_LEVEL: Record<string, unknown> = {
  displayName: '成绩等级',
  description: '按百分制阈值划分的等级评判标准',
  definition: '# 成绩等级评判\n- 0 ≤ 分数 < 60 → 不及格\n',
};

function docWithRegistry(standards: Record<string, unknown>): Record<string, unknown> {
  // _doc_with_registry: 顶层 standards 注册表。
  return { ontology: 'test.standards', standards };
}

function docWithJudgedBy(judgedBy: unknown): Record<string, unknown> {
  // _doc_with_judged_by: 指标通过 judgedBy 引用顶层标准。
  return {
    ontology: 'test.standards',
    standards: { gradeLevel: GRADE_LEVEL },
    metrics: {
      examScore: {
        displayName: '考试成绩',
        description: '学生的百分制考试成绩',
        guidance: '# 考试成绩计算指南\n',
        facts: ['Exam'],
        judgedBy,
      },
    },
  };
}

// ── Schema acceptance ───────────────────────────────────────────────────────

describe('standards schema — acceptance', () => {
  it('accepts the top-level standards registry', () => {
    // test_schema_accepts_top_level_standards
    expect(validator.validate(docWithRegistry({ gradeLevel: GRADE_LEVEL }), '<inline>')).toEqual(
      [],
    );
  });

  it('accepts a judgedBy reference', () => {
    // test_schema_accepts_judged_by_reference
    expect(validator.validate(docWithJudgedBy(['gradeLevel']), '<inline>')).toEqual([]);
  });

  it('accepts a qualified judgedBy reference', () => {
    // test_schema_accepts_qualified_judged_by
    const doc = {
      ontology: 'test.standards',
      imports: [{ module: 'qxzg.hr', alias: 'hr' }],
      metrics: {
        examScore: {
          displayName: '考试成绩',
          description: 'd',
          guidance: 'g',
          facts: ['Exam'],
          judgedBy: ['hr:baselineGrade'],
        },
      },
    };
    expect(validator.validate(doc, '<inline>')).toEqual([]);
  });

  it('accepts an empty judgedBy list', () => {
    // test_schema_accepts_empty_judged_by
    expect(validator.validate(docWithJudgedBy([]), '<inline>')).toEqual([]);
  });
});

// ── Schema rejection ────────────────────────────────────────────────────────

describe('standards schema — rejection', () => {
  it('rejects duplicate judgedBy items', () => {
    // test_schema_rejects_duplicate_judged_by
    expect(
      validator.validate(docWithJudgedBy(['gradeLevel', 'gradeLevel']), '<inline>').length,
    ).toBeGreaterThan(0);
  });

  it('rejects a non-array judgedBy', () => {
    // test_schema_rejects_non_array_judged_by
    const findings = validator.validate(docWithJudgedBy('gradeLevel'), '<inline>');
    expect(findings.length).toBeGreaterThan(0);
  });

  it('rejects inline standards nested in a metric definition', () => {
    // test_schema_rejects_inline_standards_in_metric_def
    // Review Focus 1：迁移漏改的内嵌 map 必须报错，不能静默忽略。
    const doc = {
      ontology: 'test.standards.legacy',
      metrics: {
        examScore: {
          displayName: '考试成绩',
          description: 'd',
          guidance: 'g',
          facts: ['Exam'],
          standards: { gradeLevel: GRADE_LEVEL },
        },
      },
    };
    const findings = validator.validate(doc, '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    // engine wording (M13): jsonschema names the offending key in its
    // additionalProperties message; ajv's message says `additional` instead,
    // so the disjunction mirrors the functions.spec precedent.
    expect(
      findings.some((f) => f.message.includes('standards') || f.message.includes('additional')),
    ).toBe(true);
  });

  it('rejects a standard missing required fields', () => {
    // test_schema_rejects_standard_missing_required_fields
    const doc = docWithRegistry({ gradeLevel: { displayName: '成绩等级' } });
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects an empty standard displayName', () => {
    // test_schema_rejects_empty_standard_display_name
    const doc = docWithRegistry({ gradeLevel: { ...GRADE_LEVEL, displayName: '' } });
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects an illegal standard name', () => {
    // test_schema_rejects_illegal_standard_name
    expect(
      validator.validate(docWithRegistry({ 'grade.level': GRADE_LEVEL }), '<inline>').length,
    ).toBeGreaterThan(0);
  });

  it('rejects a datatype-keyword standard name', () => {
    // test_schema_rejects_datatype_keyword_standard_name
    expect(
      validator.validate(docWithRegistry({ string: GRADE_LEVEL }), '<inline>').length,
    ).toBeGreaterThan(0);
  });

  it('rejects standards declared on a class', () => {
    // test_schema_rejects_standards_on_class
    const doc = {
      ontology: 'test.standards.scope',
      classes: { Student: { standards: { gradeLevel: GRADE_LEVEL } } },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });
});

// ── Parsing ─────────────────────────────────────────────────────────────────

const PARSING_YAML = `
ontology: test.standards.parsing
imports:
  - { module: qxzg.hr, alias: hr }
classes:
  Exam: {}
standards:
  gradeLevel:
    displayName: 成绩等级
    description: 按百分制阈值划分的等级评判标准
    definition: |
      # 成绩等级评判
      - 0 ≤ 分数 < 60 → 不及格
      - 60 ≤ 分数 < 80 → 良好
metrics:
  examScore:
    displayName: 考试成绩
    description: 学生的百分制考试成绩
    facts: [Exam]
    guidance: |
      # 考试成绩计算指南
    judgedBy: [gradeLevel, hr:baselineGrade]
  finalScore:
    displayName: 期末总评
    description: 加权总评
    facts: [Exam]
    guidance: |
      # 期末总评计算指南
    judgedBy: [gradeLevel]
`;

describe('standards parsing', () => {
  it('parses the top-level standards registry', () => {
    // test_validator_parses_top_level_standards
    expect(validateContent(PARSING_YAML, { filePath: 'standards.aol.yaml' }).errorCount).toBe(0);

    const doc = parseAolContent(PARSING_YAML, 'standards.aol.yaml');
    expect(Object.keys(doc.standards)).toEqual(['gradeLevel']);
    const sdef = doc.standards['gradeLevel'];
    expect(sdef.name).toBe('gradeLevel');
    expect(sdef.displayName).toBe('成绩等级');
    expect(sdef.description).toBe('按百分制阈值划分的等级评判标准');
    expect(sdef.definition).toContain('- 0 ≤ 分数 < 60 → 不及格');
    expect(sdef.definition.endsWith('\n')).toBe(true);
    expect(sdef.location).toBeDefined();
  });

  it('keeps qualified judgedBy refs verbatim', () => {
    // test_validator_parses_judged_by_as_raw_refs — Review Focus 3：带前缀引用原样保留在 judged_by 里。
    const doc = parseAolContent(PARSING_YAML, 'standards.aol.yaml');
    expect(doc.metrics['examScore'].judgedBy).toEqual(['gradeLevel', 'hr:baselineGrade']);
    expect(doc.metrics['finalScore'].judgedBy).toEqual(['gradeLevel']);
  });

  it('parses a shared standard once', () => {
    // test_shared_standard_parsed_once
    const doc = parseAolContent(PARSING_YAML, 'standards.aol.yaml');
    expect(Object.keys(doc.standards)).toHaveLength(1);
    expect(doc.metrics['examScore'].judgedBy[0]).toBe(doc.metrics['finalScore'].judgedBy[0]);
  });

  it('parses an absent standards section as empty', () => {
    // test_document_without_standards_parses_empty
    const yamlContent = `
ontology: test.standards.absent
classes:
  Cycle: {}
metrics:
  throughput:
    displayName: 产量
    description: 好品数
    facts: [Cycle]
    guidance: |
      # 产量计算指南
`;
    const doc = parseAolContent(yamlContent, 'no-standards.aol.yaml');
    expect(Object.keys(doc.standards)).toEqual([]);
    expect(doc.metrics['throughput'].judgedBy).toEqual([]);
  });
});
