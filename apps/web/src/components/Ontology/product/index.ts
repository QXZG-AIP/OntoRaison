export { default as ProductGroupDialog } from './ProductGroupDialog';
export { createOntologyProductGroup } from './create';
export { buildProductYaml, relationsAmong } from './subgraph';
export type { ReuseRelation } from './subgraph';
export { countViewsByClass } from './overview';

export type OntologyGraphLayer =
  | 'overview'
  | 'product'
  | 'full'
  | 'domainOverview'
  | 'domain';

/** Drop a product group; member classes lose their overview coverage mark. */
export function removeOntologyProduct<T extends { id: string }>(
  products: T[],
  productId: string,
): T[] {
  return products.filter((product) => product.id !== productId);
}
