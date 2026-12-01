import { MongoClient } from 'mongodb';

/**
 * Test-only helper (excluded from the API build by `tsconfig.json`).
 *
 * vitest runs spec files in parallel, and every mongo suite starts from a clean
 * slate by dropping its own database. They therefore need distinct databases:
 * one shared test database would have each suite deleting another's rows.
 */
export function mongoSuiteUri(base: string, suite: string): string {
  const url = new URL(base);
  const current = url.pathname.replace(/^\//, '');
  url.pathname = `/${current || 'test'}_${suite}`;
  return url.toString();
}

export async function dropMongoDatabase(uri: string): Promise<void> {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    await client.db().dropDatabase();
  } finally {
    await client.close();
  }
}
