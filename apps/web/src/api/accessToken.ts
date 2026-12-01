/** Standalone ontology-api leaves these routes open. The host-app proxy requires a JWT on every path. */
export function shouldAttachAccessToken(path: string, hostSuppliesToken: boolean): boolean {
  if (hostSuppliesToken) {
    return true;
  }
  return !path.includes('/ontologies') && !path.includes('/datasources');
}
