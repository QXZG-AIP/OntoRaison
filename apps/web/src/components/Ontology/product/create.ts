import type { TOntologyProduct } from 'librechat-data-provider';

export function createOntologyProductGroup(input: {
  code: string;
  name?: string;
  entityNames: string[];
}): TOntologyProduct {
  const code = input.code.trim() || `P-${String(Date.now()).slice(-4)}`;
  const now = new Date().toISOString();
  const product: TOntologyProduct = {
    id: `prod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: (input.name?.trim() || `${code} Product`).slice(0, 120),
    code: code.slice(0, 64),
    entityNames: [...new Set(input.entityNames.map((name) => name.trim()).filter(Boolean))],
    createdAt: now,
    updatedAt: now,
  };
  return product;
}
