# Datasource contract (RATIO-UI ↔ consumers)

## Access

Datasources are a **shared** configuration pool:

- Any authenticated user may list, create, update, delete, and test connections.
- There is no per-user ownership; everyone sees and may modify the same records.

## Storage

Datasources are stored in **MongoDB** (`datasources` collection).

Credentials (`connection.username` / `connection.password` / `connection.uri`) are stored as **`v1:` AES-256-GCM ciphertext** in the database. The write path refuses to persist plaintext and requires the `DATASOURCE_ENCRYPTION_KEY` (or `DATASOURCE_ENCRYPTION_KEY_FILE`, which takes precedence) to be configured — a missing/invalid key fails the write with `503 MISSING_KEY`.

The HTTP API **never** returns plaintext or ciphertext credentials — `username`, `password`, and `uri` are always masked as `******` in responses. On update, omit or send empty username/password/uri to keep the stored value; an unchanged field is reused byte-for-byte without re-encryption.

## SQLite file datasources

Use `dbtype: "sqlite"` and put the API server's file path in `connection.database`.
Relative paths resolve inside `data/datasources` under the repository, or the directory
set by `SQLITE_DATASOURCE_ROOT`. Absolute paths within that directory are also accepted.
The driver opens the file read-only, uses SQLite's `main` namespace, and does not
require any network connection or database credentials.

## MongoDB datasources

Use `dbtype: "mongodb"` with either a `connection.uri` or a structured
`connection` (`host`, `port` optional default 27017, `database`, optional
`username` / `password`, `authSource`, `replicaSet`, `tls`). A URI is
authoritative; when it carries userinfo, that credential wins over structured
username/password. The URI MUST include a database. Credentials are optional for
unauthenticated deployments.

MongoDB metadata behavior:

- `/tables` returns collections (`type: "collection"`); `/views` returns
  MongoDB views (`type: "view"`). `namespace` is the connected database.
- `/columns?table=<collection>` treats `table` as the raw collection name (dots
  and Unicode are allowed; it is not split as `[namespace.]table`). It samples at
  most 100 documents with `$sample`, returns top-level fields with best-effort
  types, marks `_id` as primary, and marks fields missing or null in samples as
  nullable. Empty collections return `columns: []`. Document values are never
  returned.
- `/schema` is lazy for MongoDB: it returns collections with `columns: []` and
  MUST NOT sample. Call `/columns` for the selected collection.
- `POST /query` supports `language: "mongodb"` with a `document` payload:
  `{ collection, pipeline? | filter/projection/sort/limit }`. `pipeline` is
  exclusive with `filter`, `projection`, `sort`, and `limit` find fields. A
  MongoDB datasource requires this explicit language; SQL requests receive
  `400 QUERY_LANGUAGE_MISMATCH`.
- MongoDB document queries reject `$out`, `$merge`, `$where`, `$function`, and
  `$accumulator` anywhere in the pipeline or find payload with
  `400 READ_ONLY_VIOLATION`. Results are capped and BSON values are normalized
  to JSON-safe values. The real write boundary is the MongoDB account; use a
  read-only account.

Field types are best-effort: `objectId` / `binary` become `string`,
`decimal128` / floating point become `number`, `long` / integer become
`integer`, `bool` becomes `boolean`, `date` becomes `datetime`, and nested
objects / arrays become `object` / `array`. Sampling is not an authoritative
schema.

## Document shape

```json
{
  "id": "data-source-001",
  "name": "夹爪电机数据",
  "description": "夹爪电机数据",
  "dbtype": "mysql",
  "connection": {
    "host": "db.example.com",
    "port": "3208",
    "database": "demo",
    "schema": "demo",
    "username": "v1:<iv>:<tag>:<ciphertext>",
    "password": "v1:<iv>:<tag>:<ciphertext>"
  }
}
```

`connection.schema` is optional and not a secret. It selects the schema/search_path used for table and column introspection (PostgreSQL). When omitted, the driver follows the connection's effective `search_path` (`current_schemas(false)`), so `"$user"` style defaults resolve to the user's own schema instead of `public`.

## API response (credentials masked)

```json
{
  "connection": {
    "host": "db.example.com",
    "port": "3208",
    "database": "demo",
    "schema": "demo",
    "username": "******",
    "password": "******"
  }
}
```

## Supported dbtype

`mysql` | `postgresql` | `clickhouse` | `sqlserver` | `doris` | `hive` | `oracle` | `mongodb`

`port` is stored as a **string**.

## Probe and query endpoints

All four are **unauthenticated**, like every other datasource route (see the risk note below).

| Method & path | Purpose | Request | Response |
|---|---|---|---|
| `GET /datasources/:id/tables?schema=` | Base tables of the datasource database | `schema` optional namespace override | `{ tables: [{ namespace, name }] }` |
| `GET /datasources/:id/views?schema=` | Views of the datasource database | `schema` optional namespace override | `{ views: [{ namespace, name }] }` |
| `GET /datasources/:id/columns?table=<[ns.]table>&schema=` | One table's columns | `table` required | `{ table: { namespace, name }, columns: [{ name, type, primary, nullable }] }` |
| `POST /datasources/:id/query` | One read-only SQL statement or MongoDB document query | `{ language?, sql?, document?, limit?, timeoutSeconds?, schema? }` | `{ columns: [{ name, type }], rows: [{}], rowCount, truncated }` |

Behavior notes:

- `limit` defaults to **2000** and is clamped to **1..5000**; `timeoutSeconds` defaults to **30** and is clamped to **1..120**. The server fetches `limit + 1` rows and reports truncation instead of streaming everything.
- `query` rejects any statement containing a write keyword (`INSERT UPDATE DELETE DROP ALTER CREATE TRUNCATE REPLACE MERGE GRANT REVOKE`), any multi-statement input, and leading keywords outside `SELECT / WITH / SHOW / DESCRIBE / DESC / EXPLAIN / PRAGMA`. Rejection is `400 READ_ONLY_VIOLATION` **before** any database connection is opened.
- `SHOW`, `DESCRIBE`, `DESC`, `EXPLAIN` and `PRAGMA` cannot be nested in a subquery, so they bypass the row-cap wrapper and run as written. Truncation is still reported and the extra row is still trimmed client-side, but those statements are not capped server-side (they are bounded by nature). `SELECT` / `WITH` are wrapped as before; comments are stripped from the wrapped copy so a trailing `--` cannot swallow the closing parenthesis.
- Every returned column must have a distinct name. Duplicates raise `400 AMBIGUOUS_COLUMNS` with the aliasing hint, because keyed-row drivers would silently keep only the last duplicate while MySQL rejects the query. Add an alias (`SELECT a.id AS a_id, b.id AS b_id`).
- `oracle` returns `400 DATASOURCE_DBTYPE_UNSUPPORTED` before connecting; `doris` / `hive` use the MySQL code path. MongoDB supports metadata and document queries; SQL `language` on MongoDB (or MongoDB `language` on a SQL datasource) returns `400 QUERY_LANGUAGE_MISMATCH`.
- MongoDB `document.pipeline` and find fields are mutually exclusive; invalid payloads return `400 INVALID_INPUT` before connecting. The row limit is the smaller of `limit` and `document.limit`; the server fetches one extra row for truncation.
- `schema` is ignored by SQL Server (the catalog is fixed per datasource). For PostgreSQL it is validated against `^[A-Za-z_][A-Za-z0-9_$]*$` and then passed as `options=-c search_path=...`; anything else (dots, spaces, quotes, semicolons) is rejected with `400 INVALID_INPUT`, since a space there would append another server setting.
- An inner `ORDER BY` inside a `query` is preserved on a best-effort basis (the statement is wrapped to apply the row cap).
- `columns[].type` is best-effort: SQL Server and ClickHouse queries report an empty type because the driver does not expose column types cheaply for that path.
- ClickHouse reports a mid-stream failure (for example `max_execution_time` being exceeded) as a row `{"exception": "Code: 159. ..."}` inside JSONEachRow output. Such a row is converted into `502 DRIVER_ERROR` instead of being returned as data.
- Driver failures return `502 DRIVER_ERROR` with credentials redacted; unknown ids return `404 NOT_FOUND`; unexpected failures return `500 INTERNAL_ERROR`.
- A non-string `sql` field returns `400 INVALID_INPUT`, not a driver error.

### Risk note (design D5)

`POST /datasources/:id/query` lets anyone who can reach the API port run read-only SQL against **any registered datasource** and read the results. Deployments MUST restrict network reachability (private network / gateway / NetworkPolicy).

The syntactic guard blocks writes, **not** privilege escalation or data exfiltration. It is keyword-based, so function calls that write or read files pass:

- `SELECT pg_terminate_backend(pid) FROM pg_stat_activity` terminates other sessions.
- `SELECT pg_read_file('/etc/passwd')` reads server-side files the database account can open.
- `COPY ... TO PROGRAM` is blocked only because `COPY` is not a whitelisted leading keyword.

Therefore every registered datasource MUST use an account whose grants are read-only and whose file/`PROGRAM` privileges are revoked; the guard is a safety net for accidental writes, not a security boundary.

MongoDB metadata and document-query routes are also unauthenticated. Metadata
exposes collection names and sampled field names; document queries return the
selected documents. Deployments MUST use a read-only MongoDB account and keep
the API behind a network boundary. The document policy blocks write stages and
server-side JavaScript, but it is not a substitute for database grants.

## Testing a stored datasource

`POST /datasources/test` resolves a stored datasource when the body carries `id`; any omitted connection field falls back to the stored value and `status` / `lastCheckedAt` are written back. Send `{ id, connection: {} }` to test with the stored credentials. **Do not** send back the masked record from `GET /datasources/:id`: `isPasswordUnchanged()` treats only empty values as "keep stored", so a literal `******` would be used as the password.

### Failed tests carry a diagnosis

A failed test answers with `200` and `ok: false`. The body adds three fields so a caller can show the reader a plain sentence instead of a socket error:

| Field | Meaning |
| --- | --- |
| `code` | Stable reason: `CONN_REFUSED`, `AUTH_FAILED`, `PERMISSION_DENIED`, `HOST_UNREACHABLE`, `TIMEOUT`, `TLS_ERROR`, `DATABASE_NOT_FOUND`, `UNKNOWN` |
| `message` | One plain sentence about what happened |
| `hint` | Exactly one recovery action |
| `detail` | Redacted driver output, for a "technical details" disclosure |

`POST /datasources/:id/schema` and the probe endpoints classify failures the same way and raise `502 DRIVER_ERROR` with `failureCode` and `hint` in the error body. Clients should show `message` plus `hint` and keep `detail` behind a disclosure; the raw driver text is never the only thing the reader sees.
