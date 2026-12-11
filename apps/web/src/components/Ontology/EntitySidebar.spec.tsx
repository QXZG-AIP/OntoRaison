import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import EntitySidebar from './EntitySidebar';
import { buildEntityGroups, countEntityGroups } from './entities';
import { parseOntology } from './model';

vi.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const model = parseOntology(`ontology: factory
version: "1"
displayName: Factory
classes:
  Asset:
    displayName: Asset
  Station:
    displayName: Station
relationships:
  hasStation:
    from: Asset
    to: Station
metrics:
  output:
    displayName: Output
    facts: [Asset]
standards:
  grade:
    displayName: Grade
`);
const groups = buildEntityGroups(model);
const counts = countEntityGroups(groups);

function sidebarElement(
  selected: ComponentProps<typeof EntitySidebar>['selected'],
  overrides: Partial<ComponentProps<typeof EntitySidebar>> = {},
) {
  return (
    <EntitySidebar
      ontologies={[]}
      ontologiesLoading={false}
      selectedId="ontology-1"
      onSelectOntology={vi.fn()}
      onCreateOntology={vi.fn()}
      onRenameOntology={vi.fn()}
      onDeleteOntology={vi.fn()}
      query=""
      onQueryChange={vi.fn()}
      model={model}
      groups={groups}
      counts={counts}
      selected={selected}
      onSelect={vi.fn()}
      canRename={false}
      canDelete={false}
      {...overrides}
    />
  );
}

function renderSidebar(
  selected: ComponentProps<typeof EntitySidebar>['selected'],
  overrides: Partial<ComponentProps<typeof EntitySidebar>> = {},
) {
  return render(sidebarElement(selected, overrides));
}

describe('EntitySidebar graph selection navigation', () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    const values = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        key: (index: number) => Array.from(values.keys())[index] ?? null,
        get length() {
          return values.size;
        },
        removeItem: (key: string) => {
          values.delete(key);
        },
        setItem: (key: string, value: string) => values.set(key, String(value)),
      } satisfies Storage,
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks the clicked graph class in the sidebar and brings it into view', async () => {
    renderSidebar({ kind: 'class', name: 'Station' });

    const row = screen.getByRole('button', { name: /Station/ });
    expect(row).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it('expands the source class and selects a relationship clicked in the graph', async () => {
    renderSidebar({ kind: 'relationship', id: 'relationship:hasStation:0' });

    const row = await screen.findByRole('button', { name: /hasStation/ });
    expect(row).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it('reopens a collapsed class group when a graph node is selected', async () => {
    const view = renderSidebar(null);
    fireEvent.click(
      screen.getByRole('button', { name: /com_ui_ontology_sidebar_class_section/ }),
    );
    expect(screen.queryByRole('button', { name: /Station/ })).not.toBeInTheDocument();

    view.rerender(sidebarElement({ kind: 'class', name: 'Station' }));

    const row = await screen.findByRole('button', { name: /Station/ });
    expect(row).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it('scrolls to a freshly clicked graph node even when its group is already open', async () => {
    const view = renderSidebar(null);
    // 实体分组默认就是展开的，这一选择不会改动任何分组开关，
    // 选中项仍必须被滚动进视野。
    scrollIntoView.mockClear();

    view.rerender(sidebarElement({ kind: 'class', name: 'Station' }));

    const row = screen.getByRole('button', { name: /Station/ });
    expect(row).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it('restores collapsed class and metric groups after remounting', async () => {
    const view = renderSidebar(null);
    fireEvent.click(
      screen.getByRole('button', { name: /com_ui_ontology_sidebar_class_section/ }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /com_ui_ontology_sidebar_metric_section/ }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Station/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Output/ })).not.toBeInTheDocument();
    });

    view.unmount();
    renderSidebar(null);

    expect(screen.queryByRole('button', { name: /Station/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Output/ })).not.toBeInTheDocument();
  });

  it('expands views and supports opening, creating, and deleting them', () => {
    const onSelectView = vi.fn();
    const onCreateView = vi.fn();
    const onDeleteView = vi.fn();
    const onShowAllViews = vi.fn();
    renderSidebar(null, {
      views: [
        {
          id: 'view-1',
          name: '产线视图',
          code: 'V-001',
          entityNames: ['Asset'],
          createdAt: '2026-11-11T00:00:00.000Z',
          updatedAt: '2026-11-11T00:00:00.000Z',
        },
      ],
      onSelectView,
      onCreateView,
      onDeleteView,
      onShowAllViews,
    });

    const group = screen
      .getByText('com_ui_ontology_products_mode')
      .closest('button') as HTMLButtonElement;
    fireEvent.click(group);
    expect(screen.queryByRole('button', { name: /产线视图/ })).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByText('com_ui_ontology_products_mode').closest('button') as HTMLButtonElement,
    );
    expect(screen.getByText('产线视图')).toBeInTheDocument();

    // "All views" stays as the first row inside the expanded list.
    fireEvent.click(
      screen.getByText('com_ui_ontology_view_all').closest('button') as HTMLButtonElement,
    );
    expect(onShowAllViews).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('产线视图').closest('button') as HTMLButtonElement);
    expect(onSelectView).toHaveBeenCalledWith('view-1');

    fireEvent.click(
      screen.getByRole('button', {
        name: /com_ui_ontology_view_delete 产线视图/,
      }),
    );
    expect(onDeleteView).toHaveBeenCalledWith('view-1');

    fireEvent.click(
      screen.getByRole('button', { name: /com_ui_ontology_product_add/ }),
    );
    expect(onCreateView).toHaveBeenCalledTimes(1);
  });

  it('collapses all three groups and clears expanded children from the shortcut', () => {
    renderSidebar(null, {
      views: [
        {
          id: 'view-1',
          name: '产线视图',
          code: 'V-001',
          entityNames: ['Asset'],
          createdAt: '2026-11-11T00:00:00.000Z',
          updatedAt: '2026-11-11T00:00:00.000Z',
        },
      ],
    });

    // Expand the first class so a nested relationship row is visible.
    const assetRow = screen.getByRole('button', { name: /Asset/ });
    fireEvent.click(assetRow.parentElement!.querySelector('button') as HTMLButtonElement);
    expect(screen.getByRole('button', { name: /hasStation/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_ontology_collapse_all' }));

    expect(screen.queryByRole('button', { name: /hasStation/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Output/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /产线视图/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grade/ })).not.toBeInTheDocument();

    // Reopening the class group keeps its children collapsed.
    fireEvent.click(
      screen.getByRole('button', { name: /com_ui_ontology_sidebar_class_section/ }),
    );
    expect(screen.getByRole('button', { name: /Asset/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hasStation/ })).not.toBeInTheDocument();
  });

  it('disables the collapse-all shortcut while searching', () => {
    const view = renderSidebar(null);
    const collapseAllButton = () =>
      screen.getByRole('button', { name: 'com_ui_ontology_collapse_all' });

    expect(collapseAllButton()).toBeEnabled();

    // 搜索时分组被强制展开，一键收起没有可见效果，按钮应禁用。
    view.rerender(sidebarElement(null, { query: 'Asset' }));
    expect(collapseAllButton()).toBeDisabled();
  });
});

