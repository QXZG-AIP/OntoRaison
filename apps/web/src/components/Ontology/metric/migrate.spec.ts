import { parseOntology } from '../model';
import { migrateLegacyMetrics } from './migrate';

const LEGACY = `ontology: production-line
version: "1.0"
displayName: Line
classes:
  Line:
    displayName: 产线
    metrics:
      throughput:
        displayName: 产线产量
        description: 按工位汇总
        guidance: 按 PayPoint 汇总
        standards:
          attainmentGrade:
            displayName: 产量达成等级
            description: 达成率分档
            definition: |
              - < 90% 未达标
  Station:
    displayName: 工位
    metrics:
      throughput:
        displayName: 工位产量
        description: 工位好品数
        guidance: 工位好品数
`;

describe('migrateLegacyMetrics', () => {
  it('hoists class-level metrics and embedded standards to the top level', () => {
    const { source, report } = migrateLegacyMetrics(LEGACY);
    const model = parseOntology(source);

    expect(model.legacyMetrics).toEqual({ classMetrics: 0, embeddedStandards: 0 });
    expect(model.metrics.map((item) => item.name)).toEqual(['throughput']);
    expect(model.metrics[0].dimensions).toEqual(expect.arrayContaining(['Line', 'Station']));
    expect(model.metrics[0].facts).toEqual([]);
    expect(model.standards.map((item) => item.name)).toEqual(['attainmentGrade']);
    expect(model.metrics[0].judgedBy).toEqual(['attainmentGrade']);
    expect(report.needsFacts).toEqual(['throughput']);
    expect(source).not.toMatch(/\n    metrics:/);
  });
});
