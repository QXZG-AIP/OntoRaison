import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, Link2, LoaderCircle, ScanSearch, Upload, X } from 'lucide-react';
import type { AuditSummary, SavedAudit } from '@ontology/shared';
import type { OntologyEditorProps } from '../../OntologyEditor';
import { api } from '../../api/client';
import Report from './Report';
import './audit.css';

type Launch = NonNullable<OntologyEditorProps['auditLaunch']>;
type Props = { launch?: Launch; onBack?: () => void; onClose?: () => void };

function download(record: SavedAudit) {
  const href = URL.createObjectURL(
    new Blob([JSON.stringify(record.bundle, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = href;
  link.download = record.id + '.audit.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

async function read(id: string) {
  if (!/^(example|[a-f0-9]{64})$/.test(id)) throw new Error('无效的审计链接');
  return (await api.get<SavedAudit>('/audits/' + id)).data;
}

function errorMessage(err: unknown) {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof message === 'string') return message;
  if (err instanceof RangeError) return '文件过大，审计包不能超过 3 MB。';
  if (err instanceof SyntaxError) return '无法读取该文件，请选择技能导出的审计 JSON。';
  return '无法打开这份审计，请检查连接或重新选择记录。';
}

export default function AuditWorkspace({ launch, onBack, onClose }: Props) {
  const [params, setParams] = useSearchParams();
  const id = params.get('auditId');
  const [record, setRecord] = useState<SavedAudit>();
  const [recent, setRecent] = useState<AuditSummary[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(true);
  const [retry, setRetry] = useState(0);
  const [action, setAction] = useState<Launch>();
  const [picked, setPicked] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const audits = record?.bundle.audits ?? [];
  const byTarget = launch?.target
    ? audits.find((item) => item.target.value.display === launch.target)
    : undefined;
  const activeId =
    (picked && audits.some((item) => item.auditId === picked) ? picked : undefined) ??
    byTarget?.auditId ??
    audits[0]?.auditId;
  const audit = audits.find((item) => item.auditId === activeId);
  const current = action ?? (!id ? launch : undefined);
  const previous = useRef<{ action: Launch; promise: Promise<string> }>();
  const navigate = (nextId: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', 'audit');
    next.set('auditId', nextId);
    setAction(undefined);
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
  useEffect(() => {
    setAction(undefined);
  }, [launch]);

  return (
    <div className="ora-audit">
      <header className="ora-line ora-bar">
        {onBack && (
          <button
            className="ora-tip-start"
            data-tip="返回本体编辑器"
            aria-label="返回本体编辑器"
            onClick={onBack}
          >
            <ArrowLeft size={17} />
          </button>
        )}
        <ScanSearch size={18} />
        <h1>数值审计</h1>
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
        <span className="ora-spacer" />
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
          <option value="example">示例 · 车间设备开机率</option>
        </select>
        <input
          type="file"
          accept=".json,application/json"
          ref={file}
          hidden
          onChange={(event) => {
            const source = event.target.files?.[0];
            event.target.value = '';
            if (source)
              setAction({
                run: async () => {
                  if (source.size > 3000000) throw new RangeError();
                  const payload = JSON.parse(await source.text());
                  return (await api.post<SavedAudit>('/audits', payload)).data.id;
                },
              });
          }}
        />
        {notice && <small role="status">{notice}</small>}
        <button
          data-tip="复制审计链接"
          aria-label="复制审计链接"
          disabled={!record || pending || !!error}
          onClick={copyLink}
        >
          <Link2 size={16} />
        </button>
        <button
          data-tip="导入技能 JSON"
          aria-label="导入技能 JSON"
          disabled={pending}
          onClick={() => file.current?.click()}
        >
          <Upload size={16} />
        </button>
        <button
          data-tip="导出技能 JSON"
          aria-label="导出技能 JSON"
          disabled={!record || pending || !!error}
          onClick={() => record && download(record)}
        >
          <Download size={16} />
        </button>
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
            <div className="ora-line">
              <button className="ora-action" onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
              <button onClick={() => navigate('example')}>查看示例</button>
            </div>
          </div>
        ) : (
          record &&
          audit && (
            <Report
              key={record.id + ':' + audit.auditId}
              record={record}
              audit={audit}
              onAudit={setPicked}
            />
          )
        )}
      </div>
    </div>
  );
}
