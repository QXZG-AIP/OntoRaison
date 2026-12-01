import { createContext, useContext, useMemo, type JSX, type ReactNode } from 'react';

import {
  defaultAolApiBaseFromGatewayEnv,
  defaultOntologyApiBaseFromGatewayEnv,
} from './api/gatewayBaseUrl';

export type ActiveOntologyInfo = {
  id: string;
  displayName: string;
};

export type OntologyRuntimeConfig = {
  /** Axios base URL for Ontology / Datasource HTTP APIs. Default `/api`. */
  apiBaseUrl?: string;
  /** Axios base URL for the AOL instantiate service. Undefined in the open-source build. */
  aolApiBaseUrl?: string;
  /** Bearer access token for API calls (host app supplies this when embedded). */
  getAccessToken?: () => string | null | undefined;
  /** Optional refresh used on 401 before retrying. */
  refreshAccessToken?: () => Promise<string | null | undefined>;
  /** Host callback when the active ontology document changes (Workbench title sync). */
  onActiveOntologyChange?: (ontology: ActiveOntologyInfo | null) => void;
  /**
   * Pin the current ontology for an agent. Only host Workbench turns this on.
   * Defaults to true when the host supplies `onActiveOntologyChange`.
   */
  showApply?: boolean;
};

const OntologyRuntimeContext = createContext<OntologyRuntimeConfig>({});

/** Module-level snapshot so axios interceptors can read the latest host config. */
let activeRuntime: OntologyRuntimeConfig = {};

export function getOntologyRuntime(): OntologyRuntimeConfig {
  return activeRuntime;
}

export function OntologyRuntimeProvider({
  value,
  children,
}: {
  value: OntologyRuntimeConfig;
  children: ReactNode;
}): JSX.Element {
  const merged = useMemo(
    () => ({
      apiBaseUrl:
        value.apiBaseUrl ?? defaultOntologyApiBaseFromGatewayEnv() ?? '/api',
      aolApiBaseUrl: value.aolApiBaseUrl ?? defaultAolApiBaseFromGatewayEnv(),
      getAccessToken: value.getAccessToken,
      refreshAccessToken: value.refreshAccessToken,
      onActiveOntologyChange: value.onActiveOntologyChange,
      showApply: value.showApply ?? Boolean(value.onActiveOntologyChange),
    }),
    [
      value.apiBaseUrl,
      value.aolApiBaseUrl,
      value.getAccessToken,
      value.refreshAccessToken,
      value.onActiveOntologyChange,
      value.showApply,
    ],
  );

  activeRuntime = merged;

  return (
    <OntologyRuntimeContext.Provider value={merged}>{children}</OntologyRuntimeContext.Provider>
  );
}

export function useOntologyRuntime(): OntologyRuntimeConfig {
  return useContext(OntologyRuntimeContext);
}
