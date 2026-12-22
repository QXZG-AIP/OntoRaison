// Lossless TMDL parser with byte-exact round-trip verification and strict unknown-keyword blocking.

const KNOWN_KEYWORDS = new Set([
  // Top-level & declarations
  'database', 'model', 'table', 'relationship', 'expression', 'role', 'perspective',
  'cultureInfo', 'dataSource', 'ref', 'annotation', 'extendedProperty', 'queryGroup',
  // Table / Model members
  'column', 'measure', 'hierarchy', 'partition', 'kpi', 'calculationGroup', 'calculationItem',
  'tablePermission', 'perspectiveTable', 'perspectiveColumn', 'perspectiveMeasure', 'perspectiveHierarchy',
  'level', 'variation', 'changedProperty', 'member', 'calendar', 'function',
  // Properties
  'compatibilityLevel', 'culture', 'defaultPowerBIDataSourceVersion', 'sourceQueryCulture',
  'dataAccessOptions', 'legacyRedirects', 'returnErrorValuesAsNull', 'discourageImplicitMeasures',
  'defaultMode', 'lineageTag', 'sourceLineageTag', 'isHidden', 'isPrivate', 'isActive',
  'isDefault', 'isNameInferred', 'isDataTypeInferred', 'isKey', 'isNullable', 'isAvailableInMdx',
  'showAsVariationsOnly', 'dataType', 'formatString', 'displayFolder', 'summarizeBy',
  'sourceColumn', 'sortByColumn', 'dataCategory', 'encodingHint', 'alignment', 'tableDetailPosition',
  'mode', 'source', 'expression', 'fromColumn', 'toColumn', 'fromCardinality', 'toCardinality',
  'crossFilteringBehavior', 'securityFilteringBehavior', 'joinOnDateBehavior', 'relyOnReferentialIntegrity',
  'defaultHierarchy', 'relationship', 'column', 'modelPermission', 'filterExpression',
  'metadataPermission', 'memberName', 'memberId', 'identityProvider', 'memberType',
  'precedence', 'ordinal', 'formatStringDefinition', 'linguisticMetadata', 'translations',
  'modelTranslation', 'tableTranslation', 'columnTranslation', 'measureTranslation',
  'hierarchyTranslation', 'levelTranslation', 'caption', 'description', 'displayFolderTranslation',
  'statusExpression', 'targetExpression', 'trendExpression', 'statusGraphic', 'trendGraphic',
  'targetFormatString', 'statusDescription', 'targetDescription', 'trendDescription',
  'type', 'queryGroup', 'resultType', 'kind', 'mAttributes', 'dataView', 'refreshPolicy',
  'incrementalGranularity', 'incrementalPeriods', 'incrementalPeriodsOffset', 'pollingExpression',
  'rollingWindowGranularity', 'rollingWindowPeriods', 'sourceExpression', 'mode',
  'excludeFromModelRefresh', 'systemManaged', 'keepUniqueRows', 'alternateOf', 'baseColumn',
  'baseTable', 'summarization', 'groupByColumns', 'parameter', 'value', 'name',
  'connectionString', 'impersonationMode', 'provider', 'isolation', 'maxConnections', 'timeout',
  'contextExpression', 'credential', 'privacySetting', 'includeAll',
]);

export function unquoteTmdlName(raw) {
  const s = raw.trim();
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replaceAll("''", "'");
  }
  return s;
}

function splitLinesPreservingEol(text) {
  const lines = [];
  let i = 0;
  while (i < text.length) {
    const lf = text.indexOf('\n', i);
    if (lf === -1) {
      lines.push({ content: text.slice(i), eol: '' });
      break;
    }
    if (lf > i && text[lf - 1] === '\r') {
      lines.push({ content: text.slice(i, lf - 1), eol: '\r\n' });
    } else {
      lines.push({ content: text.slice(i, lf), eol: '\n' });
    }
    i = lf + 1;
  }
  return lines;
}

function parseHeader(rest) {
  // Check for `keyword name = value` or `keyword: value` or `keyword name`
  const colonIdx = rest.indexOf(':');
  const eqIdx = rest.indexOf('=');
  const firstSpace = rest.search(/[\s:=]/);
  const keyword = firstSpace === -1 ? rest : rest.slice(0, firstSpace);

  if (colonIdx !== -1 && (eqIdx === -1 || colonIdx < eqIdx) && colonIdx === keyword.length) {
    return {
      kind: 'property',
      keyword,
      value: rest.slice(colonIdx + 1).trim(),
    };
  }
  if (eqIdx !== -1) {
    const lhs = rest.slice(keyword.length, eqIdx).trim();
    const rhs = rest.slice(eqIdx + 1).trim();
    return {
      kind: 'assignment',
      keyword,
      name: lhs ? unquoteTmdlName(lhs) : null,
      value: rhs,
    };
  }
  const arg = rest.slice(keyword.length).trim();
  return {
    kind: 'declaration',
    keyword,
    name: arg ? unquoteTmdlName(arg) : null,
    value: '',
  };
}

export function parseTmdl(rawText, filePath = '<memory>') {
  const rawLines = splitLinesPreservingEol(rawText);
  const root = { kind: 'file', filePath, children: [], rawLines };

  const stack = [{ indent: -1, node: root }];
  let inBacktick = false;
  let backtickNode = null;
  let inIndentedExpr = false;
  let exprIndent = 0;
  let exprNode = null;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const { content, eol } = rawLines[idx];
    const rawLine = content + eol;

    if (inBacktick) {
      backtickNode.rawBodyLines.push(rawLine);
      if (content.trim() === '```') {
        inBacktick = false;
        backtickNode = null;
      } else {
        backtickNode.bodyLines.push(content);
      }
      continue;
    }

    if (!content.trim()) {
      if (inIndentedExpr) {
        exprNode.rawBodyLines.push(rawLine);
        exprNode.bodyLines.push('');
      } else {
        stack[stack.length - 1].node.children.push({ kind: 'blank', rawLine });
      }
      continue;
    }

    const tabMatch = content.match(/^(\t*)(.*)$/);
    const indent = tabMatch[1].length;
    const rest = tabMatch[2];

    if (inIndentedExpr) {
      if (indent > exprIndent) {
        exprNode.rawBodyLines.push(rawLine);
        exprNode.bodyLines.push(content.slice(exprIndent + 1));
        continue;
      } else {
        inIndentedExpr = false;
        exprNode = null;
      }
    }

    if (rest.startsWith('///')) {
      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
      stack[stack.length - 1].node.children.push({
        kind: 'docComment',
        indent,
        text: rest.slice(3).trim(),
        rawLine,
      });
      continue;
    }

    const parsed = parseHeader(rest);
    if (!KNOWN_KEYWORDS.has(parsed.keyword)) {
      throw new Error(
        `Unrecognized TMDL keyword "${parsed.keyword}" at ${filePath}:${idx + 1}: ${rest.slice(0, 80)}`,
      );
    }

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();

    const node = {
      ...parsed,
      indent,
      lineNumber: idx + 1,
      rawLine,
      bodyLines: [],
      rawBodyLines: [],
      children: [],
    };
    stack[stack.length - 1].node.children.push(node);
    stack.push({ indent, node });

    if (parsed.kind === 'assignment') {
      if (parsed.value === '```') {
        inBacktick = true;
        backtickNode = node;
      } else if (parsed.value === '') {
        inIndentedExpr = true;
        exprIndent = indent;
        exprNode = node;
      }
    }
  }

  const rendered = renderTmdlAst(root);
  if (rendered !== rawText) {
    throw new Error(`TMDL byte-exact round-trip mismatch in ${filePath}`);
  }
  return root;
}

export function renderTmdlAst(node) {
  let out = '';
  if (node.rawLine !== undefined) out += node.rawLine;
  if (node.rawBodyLines && node.rawBodyLines.length > 0) {
    out += node.rawBodyLines.join('');
  }
  if (node.children) {
    for (const child of node.children) {
      out += renderTmdlAst(child);
    }
  }
  return out;
}

function getExprText(node) {
  if (node.bodyLines && node.bodyLines.length > 0) {
    return node.bodyLines.join('\n').trim();
  }
  return node.value || '';
}

function collectAnnotations(children) {
  const annotations = {};
  for (const ch of children) {
    if (ch.keyword === 'annotation') {
      annotations[ch.name] = getExprText(ch);
    }
  }
  return annotations;
}

function collectProps(children) {
  const props = {};
  for (const ch of children) {
    if (ch.kind === 'property') {
      props[ch.keyword] = ch.value;
    } else if (ch.kind === 'declaration' && ch.name === null && !ch.value) {
      // Boolean flag like `isHidden`, `isNameInferred`, `showAsVariationsOnly`, `isPrivate`
      props[ch.keyword] = true;
    }
  }
  return props;
}

function collectLeadingDoc(children, index) {
  const docs = [];
  for (let i = index - 1; i >= 0; i--) {
    if (children[i].kind === 'docComment') docs.unshift(children[i].text);
    else if (children[i].kind === 'blank') continue;
    else break;
  }
  return docs.length ? docs.join('\n') : undefined;
}

export function astToTmdlObjects(ast) {
  const result = {
    database: null,
    model: null,
    tables: [],
    relationships: [],
    expressions: [],
    roles: [],
    perspectives: [],
    cultures: [],
    dataSources: [],
    refs: [],
  };

  for (let i = 0; i < ast.children.length; i++) {
    const node = ast.children[i];
    if (node.kind === 'blank' || node.kind === 'docComment') continue;
    const description = collectLeadingDoc(ast.children, i);

    if (node.keyword === 'database') {
      result.database = { name: node.name, ...collectProps(node.children), annotations: collectAnnotations(node.children) };
    } else if (node.keyword === 'model') {
      result.model = { name: node.name, ...collectProps(node.children), annotations: collectAnnotations(node.children) };
    } else if (node.keyword === 'ref') {
      result.refs.push(node.name);
    } else if (node.keyword === 'expression') {
      const props = collectProps(node.children);
      result.expressions.push({
        name: node.name,
        expression: getExprText(node),
        lineageTag: props.lineageTag,
        queryGroup: props.queryGroup,
        description,
        annotations: collectAnnotations(node.children),
      });
    } else if (node.keyword === 'relationship') {
      const props = collectProps(node.children);
      result.relationships.push({
        name: node.name,
        fromColumn: props.fromColumn,
        toColumn: props.toColumn,
        fromCardinality: props.fromCardinality || 'many',
        toCardinality: props.toCardinality || 'one',
        isActive: props.isActive !== 'false',
        crossFilteringBehavior: props.crossFilteringBehavior || 'oneDirection',
        securityFilteringBehavior: props.securityFilteringBehavior,
        joinOnDateBehavior: props.joinOnDateBehavior,
        annotations: collectAnnotations(node.children),
      });
    } else if (node.keyword === 'role') {
      const props = collectProps(node.children);
      const tablePermissions = [];
      for (const ch of node.children) {
        if (ch.keyword === 'tablePermission') {
          tablePermissions.push({
            table: ch.name,
            filterExpression: getExprText(ch),
          });
        }
      }
      result.roles.push({
        name: node.name,
        modelPermission: props.modelPermission,
        tablePermissions,
        description,
      });
    } else if (node.keyword === 'cultureInfo') {
      result.cultures.push({ name: node.name, annotations: collectAnnotations(node.children) });
    } else if (node.keyword === 'perspective') {
      result.perspectives.push({ name: node.name });
    } else if (node.keyword === 'dataSource') {
      result.dataSources.push({ name: node.name, ...collectProps(node.children) });
    } else if (node.keyword === 'table') {
      const props = collectProps(node.children);
      const columns = [];
      const measures = [];
      const hierarchies = [];
      const partitions = [];
      let calculationGroup = null;

      for (let j = 0; j < node.children.length; j++) {
        const ch = node.children[j];
        if (ch.kind === 'blank' || ch.kind === 'docComment') continue;
        const chDoc = collectLeadingDoc(node.children, j);
        const chProps = collectProps(ch.children);
        const chAnn = collectAnnotations(ch.children);

        if (ch.keyword === 'column') {
          const isCalculated = ch.kind === 'assignment';
          columns.push({
            name: ch.name,
            dataType: chProps.dataType,
            sourceColumn: chProps.sourceColumn,
            expression: isCalculated ? getExprText(ch) : undefined,
            isCalculated,
            isHidden: Boolean(chProps.isHidden),
            isKey: Boolean(chProps.isKey),
            summarizeBy: chProps.summarizeBy,
            sortByColumn: chProps.sortByColumn,
            dataCategory: chProps.dataCategory,
            formatString: chProps.formatString,
            lineageTag: chProps.lineageTag,
            description: chDoc,
            annotations: chAnn,
          });
        } else if (ch.keyword === 'measure') {
          measures.push({
            name: ch.name,
            expression: getExprText(ch),
            formatString: chProps.formatString,
            displayFolder: chProps.displayFolder,
            isHidden: Boolean(chProps.isHidden),
            lineageTag: chProps.lineageTag,
            description: chDoc,
            annotations: chAnn,
          });
        } else if (ch.keyword === 'hierarchy') {
          const levels = ch.children
            .filter((lv) => lv.keyword === 'level')
            .map((lv) => ({
              name: lv.name,
              column: collectProps(lv.children).column,
              lineageTag: collectProps(lv.children).lineageTag,
            }));
          hierarchies.push({
            name: ch.name,
            isHidden: Boolean(chProps.isHidden),
            lineageTag: chProps.lineageTag,
            levels,
          });
        } else if (ch.keyword === 'partition') {
          const srcNode = ch.children.find((p) => p.keyword === 'source');
          partitions.push({
            name: ch.name,
            sourceType: ch.value || 'm',
            mode: chProps.mode || 'import',
            expression: srcNode ? getExprText(srcNode) : '',
            annotations: chAnn,
          });
        } else if (ch.keyword === 'calculationGroup') {
          const items = ch.children
            .filter((ci) => ci.keyword === 'calculationItem')
            .map((ci) => ({
              name: ci.name,
              expression: getExprText(ci),
              ordinal: collectProps(ci.children).ordinal,
            }));
          calculationGroup = { precedence: chProps.precedence, items };
        }
      }

      result.tables.push({
        name: node.name,
        lineageTag: props.lineageTag,
        isHidden: Boolean(props.isHidden),
        isPrivate: Boolean(props.isPrivate),
        showAsVariationsOnly: Boolean(props.showAsVariationsOnly),
        description,
        columns,
        measures,
        hierarchies,
        partitions,
        calculationGroup,
        annotations: collectAnnotations(node.children),
      });
    }
  }

  return result;
}
