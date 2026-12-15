import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OntologyStyleScope, ToastProvider } from '@librechat/client';
import AuditWorkspace from './components/Audit/Workspace';
import DatasourcesSettings from './components/Datasources';
import OntologyWorkspace from './components/Ontology/Workspace';
import type { OntologyPageTab } from './components/Ontology/Workspace';
import { useLocalize } from './hooks';
import { OntologyRuntimeProvider, type OntologyRuntimeConfig } from './runtime';

export type OntologyEditorProps = OntologyRuntimeConfig & {
  /**
   * Fill the parent pane (Workbench) instead of forcing 100dvh.
   * Also skips standalone login chrome — host app owns auth.
   */
  embedded?: boolean;
  /** When embedded, host already gated admin access. */
  hostAuthenticated?: boolean;
  /**
   * Datasource management tab. On by default so standalone deployments can
   * configure datasources; host Workbench shares this data with chat, so
   * hosts may pass `false` to hide it.
   */
  showDatasources?: boolean;
  /** Create an isolated QueryClient when the host does not provide one. */
  provideQueryClient?: boolean;
  /** Hosts may allow personal audits without exposing ontology administration. */
  auditOnly?: boolean;
  /** Resolve an existing answer to its stored audit ID, using the host's credentials. */
  auditLaunch?: { target?: string; run: () => Promise<string> };
  onCloseAudit?: () => void;
  onReturnToOntology?: () => void;
};

function EditorShell({
  embedded = false,
  showDatasources = true,
  auditOnly,
  auditLaunch,
  onCloseAudit,
  onReturnToOntology,
}: OntologyEditorProps) {
  const localize = useLocalize();
  const [searchParams, setSearchParams] = useSearchParams();

  const requestedTab = searchParams.get('tab');
  const inAudit = auditOnly || requestedTab === 'audit';
  const activeTab: OntologyPageTab =
    showDatasources && requestedTab === 'datasources' ? 'datasources' : 'ontology';
  const [visited, setVisited] = useState(!inAudit);

  const selectTab = (tab: OntologyPageTab) => {
    const next = new URLSearchParams(searchParams);
    next.delete('auditId');
    if (tab === 'audit') setVisited(true);
    if (tab === 'ontology') {
      onReturnToOntology?.();
      next.delete('tab');
    } else {
      next.set('tab', tab);
    }
    setSearchParams(next, { replace: true });
  };

  return (
    <div
      className="flex w-full overflow-x-clip bg-presentation [contain:paint]"
      style={embedded ? { height: '100%' } : { height: '100dvh' }}
      aria-label={localize('com_ui_ontology_tab_ontology')}
    >
      {!auditOnly && (visited || !inAudit) && (
        <div className="min-w-0 flex-1" hidden={inAudit}>
          <OntologyWorkspace
            inactive={inAudit}
            pageTab={activeTab}
            onPageTabChange={selectTab}
            datasourcesPanel={showDatasources ? <DatasourcesSettings /> : undefined}
          />
        </div>
      )}
      {inAudit && (
        <AuditWorkspace
          launch={auditLaunch}
          onClose={onCloseAudit}
          onBack={auditOnly ? undefined : () => selectTab('ontology')}
        />
      )}
    </div>
  );
}

/**
 * Library entry for the ontology editor.
 * - Standalone SPA: wrap with AuthProvider; tokens via session or runtime.
 * - host Workbench: set `embedded` + `hostAuthenticated` + `getAccessToken`;
 *   pass `showDatasources={false}` to hide the datasource tab.
 */
export default function OntologyEditor({
  embedded = false,
  hostAuthenticated = false,
  showDatasources = true,
  provideQueryClient = false,
  auditOnly,
  auditLaunch,
  onCloseAudit,
  onReturnToOntology,
  apiBaseUrl,
  aolApiBaseUrl,
  getAccessToken,
  refreshAccessToken,
  onActiveOntologyChange,
  showApply,
}: OntologyEditorProps): JSX.Element {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, networkMode: 'always' },
          mutations: { networkMode: 'always' },
        },
      }),
  );

  const runtime = useMemo(
    () => ({
      apiBaseUrl,
      aolApiBaseUrl,
      getAccessToken,
      refreshAccessToken,
      onActiveOntologyChange,
      showApply,
    }),
    [
      apiBaseUrl,
      aolApiBaseUrl,
      getAccessToken,
      refreshAccessToken,
      onActiveOntologyChange,
      showApply,
    ],
  );

  const body = (
    <OntologyStyleScope>
      <OntologyRuntimeProvider value={runtime}>
        <ToastProvider>
          <EditorShell
            auditOnly={auditOnly}
            auditLaunch={auditLaunch}
            onCloseAudit={onCloseAudit}
            onReturnToOntology={onReturnToOntology}
            embedded={embedded || hostAuthenticated}
            showDatasources={showDatasources}
          />
        </ToastProvider>
      </OntologyRuntimeProvider>
    </OntologyStyleScope>
  );

  if (provideQueryClient) {
    return <QueryClientProvider client={queryClient}>{body}</QueryClientProvider>;
  }

  return body;
}
