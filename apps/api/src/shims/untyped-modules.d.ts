// `pg` and `mssql` ship no bundled type declarations. Declare only the surface the
// datasource drivers actually use rather than a full (and drifting) re-declaration.
declare module 'pg';

declare module 'mssql' {
  export interface ConnectionPool {
    request(): { query(command: string): Promise<unknown> };
    close(): Promise<unknown>;
  }

  export function connect(config: unknown): Promise<ConnectionPool>;
}
