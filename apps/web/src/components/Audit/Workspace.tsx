import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronRight,
  FileText,
  Link2,
  LoaderCircle,
  ScanSearch,
  SquarePen,
  X,
} from 'lucide-react';
import type { AuditCapabilities, AuditSummary, SavedAudit } from '@ontology/shared';
import type { OntologyEditorProps } from '../../OntologyEditor';
import { api } from '../../api/client';
import { useLocalize } from '../../hooks/useLocalize';
import { RAISON_SITE_URL } from '../Ontology/links';
import Report from './Report';
import { exportWord } from './exportWord';
import './audit.css';

type Launch = NonNullable<OntologyEditorProps['auditLaunch']>;
type Props = { launch?: Launch; onBack?: () => void; onClose?: () => void };

async function read(id: string) {
  if (!/^(example|[a-f0-9]{64})$/.test(id)) throw new Error('无效的审计链接');
  // Reading an existing record must not depend on the subscription service.
  if (id === 'example') {
    const { data } = await api.get<AuditCapabilities>('/audits/capabilities');
    if (data.status === 'unavailable') throw new Error('审计服务暂不可用');
    if (!data.generate) return undefined;
  }
  return (await api.get<SavedAudit>('/audits/' + id)).data;
}

function ComingSoon() {
  const localize = useLocalize();
  return (
    <section className="ora-coming-soon">
      <div className="ora-coming-icon" aria-hidden>
        <ScanSearch size={34} strokeWidth={1.7} />
      </div>
      <h2>{localize('com_ui_audit_coming_soon')}</h2>
      <p>{localize('com_ui_audit_coming_soon_detail')}</p>
      <a href={RAISON_SITE_URL} target="_blank" rel="noopener noreferrer">
        {localize('com_ui_open_official_site')}
        <ArrowUpRight size={16} aria-hidden />
      </a>
    </section>
  );
}

function errorMessage(err: unknown) {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof message === 'string') return message;
  return '无法打开这份审计，请检查连接或重新选择记录。';
}

export default function AuditWorkspace({ launch, onBack, onClose }: Props) {
  const localize = useLocalize();
  const [params, setParams] = useSearchParams();
  const id = params.get('auditId');
  const [record, setRecord] = useState<SavedAudit>();
  const [recent, setRecent] = useState<AuditSummary[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(true);
  const [retry, setRetry] = useState(0);
  const [picked, setPicked] = useState<string>();
  const audits = record?.bundle.audits ?? [];
  const byTarget = launch?.target
    ? audits.find((item) => item.target.value.display === launch.target)
    : undefined;
  const activeId =
    (picked && audits.some((item) => item.auditId === picked) ? picked : undefined) ??
    byTarget?.auditId ??
    audits[0]?.auditId;
  const audit = audits.find((item) => item.auditId === activeId);
  const current = !id ? launch : undefined;
  const previous = useRef<{ action: Launch; promise: Promise<string> }>();
  const navigate = (nextId: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', 'audit');
    next.set('auditId', nextId);
    setParams(next, { replace: true });
  };
  async function copyLink() {
    if (!record) return;
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('tab', 'audit');
    url.searchParams.set('auditId', record.id);
    try {
      await navigator.clipboard.writeText(url.href);
      setNotice('已复制审计链接');
    } catch {
      setNotice('复制失败，可从地址栏复制链接');
      navigate(record.id);
    }
  }
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 2400);
    return () => clearTimeout(id);
  }, [notice]);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    let active = true;
    setError('');
    setPending(true);
    const list = api.get<AuditSummary[]>('/audits').then((r) => r.data);

    void list
      .then((rows) => {
        if (active) setRecent(rows);
      })
      .catch(() => {
        if (active) setRecent([]);
      });
    async function open() {
      if (current) {
        if (previous.current?.action !== current) {
          previous.current = { action: current, promise: current.run() };
        }
        const savedId = await previous.current.promise;
        if (active) {
          previous.current = undefined;
          navigateRef.current(savedId);
        }
        return;
      }
      const key = id || (await list)[0]?.id || 'example';
      if (!active) return;
      const saved = await read(key);
      if (active) {
        setRecord(saved);
        setPicked(undefined);
        setPending(false);
      }
    }
    void open().catch((err) => {
      if (!active) return;
      previous.current = undefined;
      setError(errorMessage(err));
      setPending(false);
    });
    return () => {
      active = false;
    };
  }, [id, current, retry]);

  return (
    <div className="ora-audit">
      <header className="ora-line ora-bar">
        <div className="ora-line ora-bar-heading">
          {onBack ? (
            <>
              <button type="button" aria-label="返回本体编辑器" onClick={onBack}>
                <SquarePen size={15} aria-hidden />
                本体编辑器
              </button>
              <ChevronRight className="ora-separator" size={15} aria-hidden />
            </>
          ) : (
            <ScanSearch size={18} aria-hidden />
          )}
          <h1>{localize('com_ui_ontology_tab_audit')}</h1>
        </div>
        {audits.length > 1 && (
          <nav className="ora-chips" aria-label="切换审计数值">
            {audits.map((item) => (
              <button
                key={item.auditId}
                aria-pressed={item.auditId === activeId}
                title={item.target.description}
                onClick={() => setPicked(item.auditId)}
              >
                {item.target.value.display}
              </button>
            ))}
          </nav>
        )}
        <div className="ora-line ora-bar-actions">
          {(record || recent.length > 0) && (
            <select
              aria-label="审计记录"
              title="选择审计记录"
              value={pending || error ? '' : (record?.id ?? '')}
              disabled={pending}
              onChange={(e) => navigate(e.target.value)}
            >
              <option disabled value="">
                {pending ? '正在打开…' : '选择审计记录'}
              </option>
              {record && record.id !== 'example' && !recent.some((r) => r.id === record.id) && (
                <option value={record.id}>{record.title}</option>
              )}
              {recent.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} · {new Date(r.createdAt).toLocaleString()}
                </option>
              ))}
              {record && (
                <option value="example">
                  {record.source === 'example' && record.title
                    ? `示例 · ${record.title}`
                    : '查看示例'}
                </option>
              )}
            </select>
          )}
          {record && (
            <>
              {notice && <small role="status">{notice}</small>}
              <button
                data-tip="复制审计链接"
                aria-label="复制审计链接"
                disabled={pending || !!error}
                onClick={copyLink}
              >
                <Link2 size={16} />
              </button>
              <button
                data-tip="导出为 Word 文档"
                aria-label="导出为 Word 文档"
                disabled={!audit || pending || !!error}
                onClick={() => exportWord(record)}
              >
                <FileText size={16} />
              </button>
            </>
          )}
          {onClose && (
            <button
              className="ora-tip-end"
              data-tip="关闭审计"
              aria-label="关闭审计"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          )}
        </div>
      </header>
      <div className="ora-body">
        {pending ? (
          <div className="ora-status" role="status">
            <LoaderCircle size={26} />
            <strong>
              {current
                ? '正在追溯' + (current.target ? ' ' + current.target : '回答中的数值')
                : '正在打开审计'}
            </strong>
            <p>
              {current
                ? '优先查找已有结果。首次生成需要一些时间，完成后会自动显示。'
                : '正在读取计算过程和依据。'}
            </p>
          </div>
        ) : error ? (
          <div className="ora-status" role="alert">
            <strong>未能打开审计</strong>
            <p>{error}</p>
            <button className="ora-action" onClick={() => setRetry((n) => n + 1)}>
              重试
            </button>
          </div>
        ) : record && audit ? (
          <Report
            key={record.id + ':' + audit.auditId}
            record={record}
            audit={audit}
            onAudit={setPicked}
          />
        ) : (
          <ComingSoon />
        )}
      </div>
    </div>
  );
}
