import type { TOntologyProduct } from 'librechat-data-provider';

/**
 * How many existing views (product groups) include each class.
 * The overview layer renders every master entity and uses this count to mark
 * the entities that are already covered by a view.
 */
export function countViewsByClass(products: TOntologyProduct[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const product of products) {
    for (const name of new Set(product.entityNames)) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return counts;
}
