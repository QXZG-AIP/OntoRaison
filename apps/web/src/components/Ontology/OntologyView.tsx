import OntologyEditor from '~/OntologyEditor';

/**
 * Standalone ontology page (:3091). Open-source default has no auth chrome.
 */
export default function OntologyView() {
  return (
    <OntologyEditor
      embedded
      hostAuthenticated
      provideQueryClient={false}
      apiBaseUrl="/api"
      showDatasources
    />
  );
}
