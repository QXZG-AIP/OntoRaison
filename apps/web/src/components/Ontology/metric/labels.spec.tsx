import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseOntology } from '../model';
import { MetricDialog } from './dialog';
import { MetricReferenceEditor } from './editor';
import { metricsWithinClasses } from './refs';

const model = parseOntology(`ontology: workforce
version: "1"
classes:
  Employee:
    properties:
      hiredAt:
        type: date
metrics:
  headcount:
    displayName: Headcount
    description: Employees
    guidance: Count employees
    facts: [Employee]
`);
const metric = model.metrics[0];

function setLanguage(language: string) {
  Object.defineProperty(window.navigator, 'language', { value: language, configurable: true });
}

afterEach(() => vi.unstubAllGlobals());

function renderDialog() {
  render(
    <MetricDialog
      open
      isNew={false}
      metric={metric}
      model={model}
      error=""
      onClose={vi.fn()}
      onSave={vi.fn()}
    />,
  );
  return document.body;
}

describe('MetricDialog reference labels', () => {
  afterEach(() => setLanguage('en-US'));

  it('uses pure Chinese labels and hints in the Chinese UI', () => {
    setLanguage('zh-CN');
    const body = renderDialog();

    expect(body).toHaveTextContent('关联实体');
    expect(body).toHaveTextContent('维度');
    expect(body).toHaveTextContent('实体或其属性');
    expect(body).toHaveTextContent('时间维度');
    expect(body).toHaveTextContent('date/datetime 属性引用');
    expect(body).toHaveTextContent('派生自');
    expect(body).toHaveTextContent('评判标准');

    expect(body).not.toHaveTextContent('derivedFrom');
    expect(body).not.toHaveTextContent('judgedBy');
    expect(body).not.toHaveTextContent('Class.prop');
  });

  it('keeps the schema field names in the English UI', () => {
    setLanguage('en-US');
    const body = renderDialog();

    expect(body).toHaveTextContent('facts');
    expect(body).toHaveTextContent('dimensions');
    expect(body).toHaveTextContent('timeDimensions');
    expect(body).toHaveTextContent('derivedFrom');
    expect(body).toHaveTextContent('judgedBy');
  });

  it('renders the timeDimensions reference list', () => {
    setLanguage('en-US');
    const onSelectClass = vi.fn();
    render(<MetricReferenceEditor
      metric={{ ...metric, timeDimensions: ['Employee.hiredAt'] }}
      model={model}
      disabled={false}
      onChange={vi.fn()}
      onSelectClass={onSelectClass}
      onSelectMetric={vi.fn()}
      onSelectStandard={vi.fn()}
    />);

    expect(screen.getByText('timeDimensions')).toBeInTheDocument();
    expect(screen.getByText('date/datetime property')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Employee.hiredAt' }));
    expect(onSelectClass).toHaveBeenCalledWith('Employee');
  });

  it('offers date properties only in the timeDimensions picker, not dimensions', () => {
    setLanguage('en-US');
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    render(<MetricReferenceEditor
      metric={metric}
      model={model}
      disabled={false}
      onChange={vi.fn()}
      onSelectClass={vi.fn()}
      onSelectMetric={vi.fn()}
      onSelectStandard={vi.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'dimensions' }));
    expect(screen.getByRole('option', { name: 'Employee' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Employee.hiredAt' })).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'timeDimensions' }));
    expect(screen.getByRole('option', { name: 'Employee.hiredAt' })).toBeInTheDocument();
  });

  it('labels unresolved references without offering navigation and still allows removal', () => {
    setLanguage('en-US');
    const onChange = vi.fn();
    const onSelectClass = vi.fn();
    render(<MetricReferenceEditor
      metric={{ ...metric, dimensions: ['Employee', 'Employee.unknown', 'hr:Region'], derivedFrom: ['unknownMetric'] }}
      model={model}
      disabled={false}
      onChange={onChange}
      onSelectClass={onSelectClass}
      onSelectMetric={vi.fn()}
      onSelectStandard={vi.fn()}
    />);
    const invalid = screen.getByText('Employee.unknown').parentElement!;
    expect(invalid).toHaveTextContent('Undefined');
    expect(screen.queryByRole('button', { name: 'Employee.unknown' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'unknownMetric' })).not.toBeInTheDocument();
    expect(screen.getByText('hr:Region').parentElement).toHaveTextContent('Cross-module reference');
    fireEvent.click(screen.getByRole('button', { name: 'Remove reference Employee.unknown' }));
    expect(onChange).toHaveBeenCalledWith('dimensions', ['Employee', 'hr:Region']);
    expect(onSelectClass).not.toHaveBeenCalled();
  });

  it('does not anchor metrics on invalid properties or relationship placeholders', () => {
    const invalidModel = parseOntology(`ontology: test
classes:
  Employee:
    properties:
      department: { type: string }
relationships:
  relates: { from: Employee, to: Missing }
metrics:
  invalidProperty: { dimensions: [Employee.unknown] }
  placeholder: { dimensions: [Missing] }
  validProperty: { dimensions: [Employee.department] }
`);
    expect(metricsWithinClasses(invalidModel, new Set(['Employee', 'Missing'])).map(({ name }) => name))
      .toEqual(['validProperty']);
  });
});
