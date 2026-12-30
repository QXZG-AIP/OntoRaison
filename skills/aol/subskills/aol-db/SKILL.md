---
name: aol-db
description: Inspect registered datasource schemas, run read-only SQL, or preview and execute PostgreSQL data changes with aol-db. Use when asked to list tables, check a schema, query data, or write records by primary key.
version: 1.0.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# aol-db 使用指南

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> 命令：`tools/aol-db`（`@ontology/aol-db`）
> 说明：`tools/aol-db/README.md`

---

## 0. 什么时候用

**用本技能**：查询 ontology-platform 上已登记的数据源，或对已登记 PostgreSQL 数据源执行获授权的数据变更。

- **列举数据源**：`aol-db connections`
- **探查 schema**：列出表/视图、查看列、主键
- **执行查询**：CLI 或 `createClient` 发 SELECT / SHOW / DESCRIBE / EXPLAIN 等只读语句
- **写入数据**：使用本地 CLI `aol-db mutate` 预览并按主键新增、修改或删除，见 §6
- **排查问题**：数据源没登记、同名多条、类型未实现、只读检查拒绝、结果被截断、API 没启动

**不用本技能**：本体映射（→ `aol-data-binding`），本体编写（→ `agent-ontology-language`）。

---

## 1. 运行时（经 ontology-platform API）

数据源登记在 **ontology-platform** 里，不在本地 YAML。用 web 界面添加，或：

```bash
aol-db config set erp_prod --dbtype postgresql \
  --host db.internal --port 5432 --database app --user app \
  --password-stdin
```

同名已存在会返回 `error: CONFLICT`，退出 1，不会覆盖。改登记要先 `config delete` 再 `config set`。`config show` 里的口令是 `******`。

CLI 先读仓库根 `.env`，再决定 API 根地址（空白视为未设置，去掉尾部 `/`）：

1. `--api-base-url`
2. `ONTOLOGY_API_BASE_URL`
3. `API_GATEWAY_BASE_URL` 拼接 `/ontology-platform/api`
4. 仓库根 `.dev.local.ports` 中的 API 端口，缺省 `3088`

查看解析结果可运行 `aol-db api-base`。从其他技能接手时，所有命令传入其已确认的 `--api-base-url "$BASE"`。

本机默认按 `aol` §0.2 的统一命令启动（`node "<仓库根>/scripts/dev.mjs" local`，交给当前环境的受管后台任务）。可选：`AOL_DB_PAGE_SIZE`（默认 2000，1..5000）、`AOL_DB_TIMEOUT_SECONDS`（默认 30；CLI 夹到 1..300，服务端执行再夹到 120 秒）。

全局选项：`--api-base-url <url>`、`--json`、`--help` / `-h`、`--version`（`aol-db v0.1.0`）。查询还可以加 `--limit`、`--timeout`、`--schema`、`--format table|json`（默认 `json`）。

`config set` 用 `--host --port --database --user` 四个一起给，`--password` / `--password-stdin` 二选一（都给时读 stdin），可选 `--description`。**`--uri` 只对 `mongodb` 生效**；给其它类型传 `--uri` 会直接被 CLI 拒绝：`error: USAGE --uri only applies to mongodb; use --host --port --database --user for <dbtype>`，退出 2，不发请求。MongoDB URI 自带 userinfo（`mongodb://user:pass@…`）时，`--password` 可以省略；URI 不含凭据时仍需要密码或 `--password-stdin`。

```bash
aol-db connections
aol-db tables --connection practice_clickhouse
aol-db views --connection practice_clickhouse
aol-db schema demo.cycle_statistics --connection practice_clickhouse
aol-db query "SELECT 1 AS x" --connection practice_clickhouse
aol-db query --language mongodb \
  --document '{"collection":"orders","filter":{"status":"paid"},"limit":10}' \
  --connection practice_mongo
aol-db test --connection practice_clickhouse
```

完整命令面：`connections`、`tables`、`views`、`schema`、`query`、`mutate`、`test`、`config set|list|show|delete`。

`--connection` 必须是 `connections` 打出来的 **name**，不是主机名，也不是 JDBC URL。

退出码：成功 `0`；运行时错误 `1`，stderr 一行 `error: <CODE> <message>`；用法错误 `2`，stderr 先打用法摘要再打 `error: USAGE …`。`test` 探活失败属于运行时错误（stdout 是 `failed: <message>`，退出 1），成功是 `ok (12ms)`、退出 0——直接看退出码即可，不必解析 stdout。

---

## 2. 驱动与方言

| dbtype | 行为 |
|---|---|
| `sqlite` | 支持只读文件、表和视图探查，命名空间为 `main` |
| `postgresql` | 已实现，真实 PostgreSQL 16 实测过 |
| `mysql` | 已实现，真实 MySQL 8.4 实测过 |
| `clickhouse` | 已实现（真实实例冒烟跑过） |
| `sqlserver` | 已实现；未对真实实例实测 |
| `doris` / `hive` | 走 MySQL 协议，没有单独验证 |
| `oracle` | `DATASOURCE_DBTYPE_UNSUPPORTED`，退出 1 |
| `mongodb` | 元数据支持（`test` / `tables` / `views` / `schema`）+ 只读文档查询（`query --language mongodb --document`） |

`sqlserver` 的元数据 SQL 和行数包装只有单测。`doris` / `hive` 同理，按 MySQL 协议发语句但没有实例验证。

MongoDB 的 `/schema` 是 lazy 的：只返回 collection 名，字段要再跑 `aol-db schema <collection>`（服务端 `$sample` 最多 100 条文档）。collection 名按原样处理，允许点和 Unicode。

`--schema` 各后端含义不同：MySQL 是 database、ClickHouse 是 database、PostgreSQL 是 schema（会拼进 `options=-c search_path=…`，因此必须是 `[A-Za-z_][A-Za-z0-9_$]*`，否则 `INVALID_INPUT`）。SQLite 使用 `main`，可省略。MongoDB 的 namespace 固定为连接的 database。其他后端不传时用连接默认值。

---

## 3. Schema 探查

### CLI

```bash
aol-db tables --connection practice_clickhouse
aol-db views --connection practice_clickhouse --schema demo
aol-db schema demo.cycle_statistics --connection practice_clickhouse
```

`tables` / `views` 一行一个 `namespace.name`（没有 namespace 时只打 name）。`schema` 把第一个点前面的部分当作 namespace；同时给了 `--schema` 时旗标优先。列行格式是 `name: TYPE NOT NULL (PK)`，缺的片段省略。

**表名本身含点就没法寻址。** 服务端只接受 `[namespace.]table` 两段，多一个点即 `error: INVALID_INPUT Table name must be [namespace.]table.`。ClickHouse 的 `demo..inner_id.<uuid>` 这类表（`tables` 会原样列出）目前查不到列；`--schema demo` 也救不回来，因为表名剩下两段以上。

`schema` 查不到列时**输出为空且退出 0**，与「表不存在」不区分。判断表是否真的存在，先跑 `tables` 或用 `query "SHOW TABLES"` / 查 `system.tables`。

### 库

```ts
import { createClient, loadRepoEnv, resolveConfig } from '@ontology/aol-db';

loadRepoEnv();
const client = createClient(resolveConfig());
const source = await client.resolveConnection('practice_clickhouse');
const tables = await client.listTables(source.id);
const columns = await client.describeTable(source.id, 'cycle_statistics', 'demo');
```

---

## 4. 查询执行

### CLI

```bash
aol-db query "SELECT number FROM system.numbers LIMIT 10" \
  --connection practice_clickhouse --limit 3 --format table
```

默认 `--format json`，stdout **只是行数组**（不含列元数据）。`query` 用 `--format` 而不是 `--json` 控制输出；`--json` 对 `query` 无效，两者同时给时以 `--format` 为准。

超过 `--limit` 时 stderr 一行 `warning: RESULT_TRUNCATED`，退出码仍是 0。`--limit` 大于 5000 时另有一行 `warning: LIMIT_CLAMPED 5000`，实际按 5000 执行；`--limit` 不写则用 `AOL_DB_PAGE_SIZE`（默认 2000）。**出现截断时不要把本次返回行当全集**：计算占比、总计或完整 Top-N 前，改用 SQL 内聚合降维，或提高 `--limit`（≤ 5000）重跑并确认无截断。

**查询可观测性**：平台在进程内保留最近 200 条查询记录（SQL 截 500 字符，成功记行数、失败记错误码），`GET "$BASE/datasources/_query_log"` 最新优先、可按 `?datasource=<id>` 过滤；重启后清空，不是持久审计日志。排查「这条 SQL 是否真的执行、耗时多少、为什么失败」时用它。

### 库

```ts
import { createClient, loadRepoEnv, resolveConfig } from '@ontology/aol-db';

loadRepoEnv();
const client = createClient(resolveConfig());
const source = await client.resolveConnection('practice_clickhouse');
const result = await client.query(
  source.id,
  'SELECT number FROM system.numbers LIMIT 10',
  { limit: 3, timeoutSeconds: 30 },
);
// result.rows 是已取回的行；result.truncated === true 表示还有没取完的
```

ClickHouse 的 64 位整数在 JSON 里可能是字符串（`"0"` 而不是 `0`）。`result.columns[].type` 对 ClickHouse 和 SQL Server 可能是空串，只能靠 `describeTable` 拿类型。

---

## 5. 只读检查规则

CLI 在发请求之前检查，服务端对同一条 SQL 再强制一次。拒绝时 stderr 为 `error: READ_ONLY_VIOLATION <reason>`，退出 1，并且 CLI **不会发 HTTP**。

被拦截的词：`INSERT` `UPDATE` `DELETE` `DROP` `ALTER` `CREATE` `TRUNCATE` `REPLACE` `MERGE` `GRANT` `REVOKE`。

允许开头：`SELECT`、`WITH`、`SHOW`、`DESCRIBE`、`DESC`、`EXPLAIN`、`PRAGMA`。

注释和字符串会先剥掉。`SELECT '-- DROP TABLE t'` 放行；`SELECT 1; DROP TABLE t` 拒绝。结尾单独一个分号可以。

`SHOW` / `DESCRIBE` / `DESC` / `EXPLAIN` / `PRAGMA` 不能套进子查询，所以不经过限行包装器，按原句执行；`SELECT` / `WITH` 会被包装以施加行上限，包装前先剥注释，结尾写 `-- note` 也没问题。

**这道检查只认关键字，不认函数调用。** `SELECT pg_terminate_backend(pid) FROM pg_stat_activity`、`SELECT pg_read_file('/etc/passwd')` 都能通过。因此登记的数据源必须是只读账号，且不能有文件 / `PROGRAM` 类权限；这是防误写的保险，不是安全边界。

---

## 6. PostgreSQL 写入

`mutate` 是本地 CLI 命令。CLI 通过平台解析逻辑连接名，再使用进程启动时由密钥或本地配置注入的 `AOL_DB_WRITE_URL` 直连 PostgreSQL。该 URL 需要包含单独授权的写入账号及其密码。主机、端口和数据库必须与平台登记一致。使用 `postgresql://` 或 `postgres://`，凭证中的保留字符用 URL 编码。默认验证 TLS，可用 `NODE_EXTRA_CA_CERTS` 配置 CA，明确使用无 TLS 的环境可指定 `sslmode=disable`。将凭证保留在已有的配置和密钥系统里。平台登记的查询账号应保持只读。

计划用 JSON 文件或标准输入传入。每份计划作用于同一 schema、同一张基表和同一操作，最多 500 行。每行用 `key` 提供全部真实主键列，用 `values` 提供物理列和值。支持字符串、数字、布尔和 `null`，大整数或需精确保留的小数用字符串传递。

```json
{
  "schema": "public",
  "table": "purchase_orders",
  "operation": "update",
  "rows": [
    {"key": {"billno": "PO-123"}, "values": {"status": "closed"}}
  ]
}
```

- `insert` 的主键须尚不存在，`values` 可省略，数据库对未提供的列照常应用默认值。
- `update` 用已有主键定位记录，`values` 至少有一列，主键列只放在 `key`。
- `delete` 用已有主键定位记录，每行只提供 `key`。执行前根据业务约束核对级联及触发器。

```bash
aol-db mutate plan.json --connection erp_test
aol-db mutate plan.json --connection erp_test --apply --expect-preview <预览返回的preview>
```

预览只读，返回 `status: preview`、`plannedRows` 和 `preview`。提交命令复核计划、写入账号、表和目标行版本，同一事务执行并在提交前检查影响行数及目标状态。成功返回 `status: committed` 和 `affectedRows`。提交后用 `aol-db query` 或业务接口复核。遇到 `WRITE_OUTCOME_UNKNOWN` 时先回查，不直接重试。各 SQL 语句的 `--timeout` 上限 120 秒。业务语义解析和写库后核验见 [aol-use](../aol-use/SKILL.md)。

## 7. 常见问题

### `API_UNREACHABLE`

stderr 含 `API_UNREACHABLE` 和实际使用的 base URL，退出 1。按 `aol` §0.2 启动，或用 `--api-base-url` 指定。使用 gateway 部署时确认 `API_GATEWAY_BASE_URL` 能拼出 `/ontology-platform/api`。

### `API_TIMEOUT`

API 能连上，但请求超过了本地 HTTP 超时（`AOL_DB_TIMEOUT_SECONDS`，查询时取「`--timeout` + 5 秒」和它的较大值）。先确认查询本身是否真的跑得动，再考虑调大 `--timeout`。注意服务端把 `timeoutSeconds` 夹在 1..120。

### `AMBIGUOUS_COLUMNS`

查询选出了重名列（典型是 `SELECT a.id, b.id FROM t1 a JOIN t1 b …`）。按列名建对象的驱动会静默只剩最后一列，MySQL 则直接报错，所以统一在服务端拒绝。给每列加别名：`SELECT a.id AS a_id, b.id AS b_id`。

### `NOT_FOUND` / `CONNECTION_AMBIGUOUS`

`--connection` 必须和登记的 `name` 全等。没有这条是 `NOT_FOUND`；同名多于一条是 `CONNECTION_AMBIGUOUS`，message 里带各个 id。绑定文件里的 connection 名同样要对上，见 `aol-data-binding`。

### `DATASOURCE_DBTYPE_UNSUPPORTED`

`oracle` 在连库之前就拒绝。`mongodb` 支持元数据和文档查询；对 MongoDB 传 SQL `language`、或对 SQL 数据源传 `language=mongodb`，返回 `QUERY_LANGUAGE_MISMATCH`。`doris` / `hive` 走 MySQL 路径，不是这条错误。

### `QUERY_LANGUAGE_MISMATCH`

MongoDB 数据源必须使用 `--language mongodb --document <json>`；SQL 数据源使用默认 `--language sql` + SQL 位置参数。两者不能混用。

### `READ_ONLY_VIOLATION`（MongoDB）

MongoDB 文档查询拒绝 `$out`、`$merge`、`$where`、`$function`、`$accumulator`，包括嵌套在 `$facet` / `$lookup` 子管道里的情况。其余管道阶段放行；真正的写边界仍是只读 MongoDB 账号。

### 查询被拒绝（read-only）

看 SQL 里有没有写关键词，或分号后面还有第二条语句。字符串里的 `DROP` 不会触发。

### 结果被截断

stderr 的 `warning: RESULT_TRUNCATED` 表示只返回了 `--limit` 行（服务端最多 5000）。缩小查询或加大 `--limit`。退出码是 0。

如果同时看到 `warning: LIMIT_CLAMPED 5000`，说明 `--limit` 本身超过上限被压到 5000，继续加也没用，要在 SQL 里自己限定范围。

### `schema` 什么都不输出

查不到列和表不存在目前不可区分，两者都是空输出 + 退出 0。先用 `tables` 或 `query "SHOW TABLES"` 确认表名；表名本身带点（ClickHouse 的 `.inner_id.<uuid>`）时当前无法寻址。
