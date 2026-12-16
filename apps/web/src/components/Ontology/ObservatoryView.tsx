import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Box, Crosshair, RotateCcw, Search, X } from 'lucide-react';
import { useLocalize } from '~/hooks';
import type { OntologyModel } from './model';
import type { SceneData } from './observatory';
import type { SceneController } from './scene';

const kindKeys = {
  class: 'com_ui_ontology_class_section',
  metric: 'com_ui_ontology_metric_section',
  standard: 'com_ui_ontology_standard_section',
  view: 'com_ui_ontology_products_mode',
};

interface Props {
  data: SceneData;
  model: OntologyModel;
  onExit: () => void;
  onFailure: () => void;
}

export default function Observatory({ data, model, onExit, onFailure }: Props) {
  const t = useLocalize();
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const controller = useRef<SceneController | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, select] = useState(data.selected);
  const [query, setQuery] = useState('');
  const nodes = useMemo(() => new Map(data.nodes.map(n => [n.id, n])), [data]);
  const node = selected && nodes.get(selected);
  const adjacent = node ? data.links.filter(e => e.source === selected || e.target === selected) : [];
  const properties = node && node.kind === 'class' ? model.properties.filter(p => p.owner === node.name) : [];
  const results = data.nodes.filter(n =>
    `${n.label} ${n.name}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    const host = stage.current!;
    const modal = dialog.current!;
    let active = true;
    const fail = () => { if (active) onFailure(); };
    const start = async () => {
      if (!modal.showModal) return fail();
      modal.showModal();
      const { mountScene } = await import('./scene');
      if (!active) return;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
      if (!context) return fail();
      controller.current = mountScene(host, canvas, context, data, id => {
        setQuery('');
        select(id);
      }, fail);
      setLoading(false);
    };
    void start().catch(fail);
    return () => {
      active = false;
      controller.current?.dispose();
      controller.current = null;
      if (modal.open) modal.close();
    };
  }, [data, onFailure]);

  const focus = (id: string | null) => {
    setQuery('');
    select(id);
    controller.current?.focus(id);
  };

  return (
    <dialog ref={dialog} className="orbit-view" aria-label={t('com_ui_space_open')}
      onCancel={event => { event.preventDefault(); onExit(); }}>
      <header>
        <Box size={22} />
        <strong>{model.metadata.displayName || model.metadata.ontology}</strong>
        <small>{model.metadata.version}</small>
        <span>{t('com_ui_space_open')} · {t('com_ui_space_readonly')}</span>
        <button type="button" onClick={onExit}><ArrowLeft size={16} />{t('com_ui_space_back')}</button>
      </header>
      <div className="orbit-body">
        <div className="orbit-stage" ref={stage} />
        {loading && <span role="status">{t('com_ui_space_loading')}</span>}
        <aside className="orbit-browser" aria-busy={loading}>
          <label>
            <Search size={15} />
            <input type="search" aria-label={t('com_ui_space_search')} placeholder={t('com_ui_space_search')}
              value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          {query || !node ? (
            <div className="orbit-directory">
              {!results.length && <p>{t('com_ui_space_none')}</p>}
              {results.map(n => (
                <button type="button" key={n.id} disabled={loading} onClick={() => focus(n.id)}>
                  <i data-kind={n.kind} />{n.label}<small>{t(kindKeys[n.kind])}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="orbit-details" key={node.id}>
              <div><i data-kind={node.kind} />{t(kindKeys[node.kind])}
                <button type="button" aria-label={t('com_ui_close')} onClick={() => focus(null)}><X size={17} /></button>
              </div>
              <h2>{node.label}</h2>
              {node.name !== node.label && <code>{node.name}</code>}
              {node.description && <p>{node.description}</p>}
              <h3>{t('com_ui_space_related')} · {adjacent.length}</h3>
              {adjacent.map((edge, index) => {
                const outgoing = edge.source === selected;
                const other = nodes.get(outgoing ? edge.target : edge.source)!;
                return (
                  <button type="button" key={index} disabled={loading} onClick={() => focus(other.id)}>
                    <i data-kind={other.kind} />{other.label}
                    <small>{edge.label} {!edge.directed ? '↔' : outgoing ? '→' : '←'}</small>
                  </button>
                );
              })}
              {properties.length > 0 && <h3>{t('com_ui_ontology_property_section')} · {properties.length}</h3>}
              {properties.map(p => <div key={p.id}>{p.name}<small>{p.datatype}</small></div>)}
            </div>
          )}
        </aside>
      </div>
      <footer>
        <Crosshair size={15} />
        {t('com_ui_space_counts', { nodes: data.nodes.length, links: data.links.length })}
        <span>{t('com_ui_space_hint')}</span>
        <button type="button" onClick={() => controller.current?.reset()}>
          <RotateCcw size={15} />{t('com_ui_space_reset')}
        </button>
      </footer>
    </dialog>
  );
}
