# aol-db（`@ontology/aol-db`）

查看 ontology-platform 已登记的数据源、探查表和视图、运行只读 SQL 和测试连接。查询走平台 HTTP API。`mutate` 可在本机预览并提交 PostgreSQL 数据变更。

## 安装

```bash
npm i -g @ontology/aol-db
```

在本仓库里开发时不需要全局安装：

```bash
npm run build:aol-db
node tools/aol-db/dist/bin.js --help
```

`npm install` 之后也可以直接跑 `node_modules/.bin/aol-db`。需要 Node.js ≥ 22.13。

## Base URL

CLI 沿用本次进程指定的平台，未指定时使用仓库根目录的 `.env` 配置。地址选择顺序如下。空白值视为没设，结果去掉尾部 `/`。

1. `--api-base-url <url>`
2. `ONTOLOGY_API_BASE_URL`
3. `API_GATEWAY_BASE_URL` 去掉尾部 `/` 后拼接 `/ontology-platform/api`（部署时注入 gateway 走这里）
4. `<仓库根>/.dev.local.ports` 的 `api` 端口（`./start.sh` 写的实际端口，默认端口被占用时会后移）
5. `http://127.0.0.1:3088/api`

用 `aol-db api-base` 查看本次实际选定的 API 地址。

本机先 `./start.sh` 拉起 API，默认就能连上；端口被占用而后移时，也会跟着 `.dev.local.ports` 走。

## 快速开始

下面的 `practice_clickhouse` 是平台登记的连接名示例，不是主机名。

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

## 命令参考

成功退出码 0。运行时错误退出码 1，stderr 一行 `error: <CODE> <message>`。用法错误退出码 2，stderr 先打用法摘要，再一行 `error: USAGE …`。

| 命令 | 选项 | 退出 |
|---|---|---|
| `connections` | `--json` | 0 / 1 |
| `tables` | `--connection <name>`（必填）、`--schema <ns>`、`--json` | 0 / 1 / 2 |
| `views` | `--connection <name>`（必填）、`--schema <ns>`、`--json` | 0 / 1 / 2 |
| `schema <[namespace.]table>` | `--connection <name>`（必填）、`--schema <ns>`、`--json` | 0 / 1 / 2 |
| `query <sql>` | `--connection <name>`（必填）、`--limit <n>`、`--timeout <seconds>`、`--schema <ns>`、`--format table\|json`（默认 `json`） | 0 / 1 / 2 |
| `import <file.csv>` | 把 CSV 导入为只读 SQLite 数据源并登记（表名取文件名主干；列类型按内容推断；写入 `data/datasources/imports/`）。仅支持 .csv / .txt，.xlsx 请先另存为 CSV | 0 / 1 / 2 |
| `query --language mongodb --document <json>` | `--connection <name>`（必填）、`--limit <n>`、`--timeout <seconds>`、`--schema <ns>`、`--format table\|json`（默认 `json`） | 0 / 1 / 2 |
| `mutate <plan.json\|->` | `--connection <name>`（必填）、`--timeout <seconds>`、`--apply` 和 `--expect-preview <token>`（提交时成对传入） | 0 / 1 / 2 |
| `test` | `--connection <name>`（必填） | 0 / 1 / 2（探活失败退出 1） |
| `config set <name>` | `--dbtype <type>`（必填）；`--host --port --database --user` 四个一起给；`--password <p>` 或 `--password-stdin` 二选一；`--description <text>` | 0 / 1 / 2 |
| `config list` | `--json` | 0 / 1 |
| `config show <name>` | `--json` | 0 / 1 / 2 |
| `config delete <name>` | 无 | 0 / 1 / 2 |

全局选项：`--api-base-url <url>`、`--json`、`--help` / `-h`、`--version`（打印 `aol-db v0.1.0`）。

`--connection` 必须和 `connections` 列出的 `name` 全等（先 trim）。0 条是 `NOT_FOUND`，多于 1 条是 `CONNECTION_AMBIGUOUS`，都退出 1。

`schema public.orders` 按第一个点拆成 namespace `public`、表 `orders`。同时写了 `--schema` 时，旗标优先。

`config set` 不覆盖已有同名登记：服务端返回 409 时 CLI 打 `error: CONFLICT …` 并退出 1。要改一条现有登记，先 `config delete` 再 `config set`。口令经 `--password` 或 `--password-stdin`（去掉尾部换行）提交；两个都给时用 stdin。平台按现有方式明文保存口令。

`--uri` 只对 `mongodb` 生效。给其它类型传 `--uri` 会被 CLI 直接拒绝：`error: USAGE --uri only applies to mongodb; use --host --port --database --user for <dbtype>`，退出 2，不发请求。MongoDB URI 自带 userinfo（`mongodb://user:pass@…`）时，`--password` 可以省略；URI 不含凭据时仍需要密码或 `--password-stdin`。

`--limit` 是正整数，不写则用 `AOL_DB_PAGE_SIZE`（默认 2000）。`--timeout` 是正整数秒，不写则用 `AOL_DB_TIMEOUT_SECONDS`（默认 30）。服务端还会再夹一层：行数 1..5000，超时 1..120 秒。

`--limit` 超过 5000 时 CLI 先打一行 `warning: LIMIT_CLAMPED 5000` 再按 5000 执行。`--timeout` 高于 `AOL_DB_TIMEOUT_SECONDS` 时，CLI 的 HTTP 超时会自动放宽到「查询超时 + 5 秒」，所以长查询不会被本地提前掐断；真的等不到时打 `error: API_TIMEOUT …`，与连不上 API 的 `API_UNREACHABLE` 区分开。

## 输出契约

- `connections`：一行一个 name。`--json` 是 `DatasourceSummary[]`。
- `tables` / `views`：一行一个 `namespace.name`；namespace 为空时只打 name。
- `schema`：一行 `name: TYPE`，不可空追加 ` NOT NULL`，主键追加 ` (PK)`。类型为空串时写成 `UNKNOWN`。
- `query`：默认只把**行数组**打成缩进 JSON（`JSON.stringify(rows, null, 2)`），不含列元数据。`--format table` 打对齐表格，最后一行是 `1 row` 或 `N rows`。
- 查询结果是用户数据，`--format table` 和 `--format json` 都**不做**口令打码；打码只作用于连接元数据（`config show`、错误信息）。
- 结果被截断时 stderr 恰好一行 `warning: RESULT_TRUNCATED`，stdout 仍是已取回的行，退出码 0。
- 输出列名必须互不相同。重名（例如 `SELECT a.id, b.id …`）会得到 `error: AMBIGUOUS_COLUMNS …`，请改成 `a.id AS a_id, b.id AS b_id`；否则按列名建对象的驱动会静默只剩最后一列，而 MySQL 会直接报错。
- 输出被管道提前关闭（`aol-db tables … | head -2`）时 CLI 正常退出 0，不打 EPIPE 堆栈。
- `test`：成功 `ok (12ms)`（没有耗时则 `ok`）并退出 0；失败 `failed: <message>` 并退出 1，脚本可直接看退出码。
- `config list`：`name  dbtype  status  host:port/database`，两空格分隔，无表头。没有 host 时退回 database。
- `config show`：多行 `key: value`。`password` 固定为 `******`，URI 里的 userinfo 口令同样打码。`--json` 是打码后的单个对象。
- ClickHouse 查询走 JSONEachRow，64 位整数可能是字符串（`"0"` 而不是 `0`）。`query` 结果里的 `columns[].type` 对 ClickHouse 和 SQL Server 可能是空串。

## 登记 SQLite 文件

```bash
aol-db config set practice --dbtype sqlite --database practice.sqlite
```

路径以 API 服务端的 `data/datasources` 为基准，可通过 `SQLITE_DATASOURCE_ROOT` 调整。登记后可测试连接、查询和绑定。

## PostgreSQL 数据变更

从进程环境注入 `AOL_DB_WRITE_URL`，使用单独授权的 PostgreSQL 账号。CLI 核对 URL 中的主机、端口、数据库与所选登记一致。默认验证 TLS，受信的额外 CA 可通过 `NODE_EXTRA_CA_CERTS` 注入。显式配置无 TLS 的环境可以使用 `?sslmode=disable`。

计划示例 `{"schema":"public","table":"orders","operation":"update","rows":[{"key":{"id":12},"values":{"status":"closed"}}]}`。

```bash
aol-db mutate plan.json --connection demo
aol-db mutate plan.json --connection demo --apply --expect-preview <token>
```

预览返回 JSON，包含 `plannedRows` 和 `preview`。提交时传入同一份计划及 `preview` 值。成功返回 `status: committed` 和 `affectedRows`。每份计划最多 500 行，作用于同一张 PostgreSQL 基表的完整主键，支持 `insert`、`update`、`delete`。详见 [aol-db 技能](../../skills/aol/subskills/aol-db/SKILL.md#6-postgresql-写入)。

## 查询的只读规则

写操作在 CLI 预检时就被拒绝，**不会发 HTTP**。服务端对同一条 SQL 再查一次，CLI 预检不是唯一门禁。

拒绝的词：`INSERT` `UPDATE` `DELETE` `DROP` `ALTER` `CREATE` `TRUNCATE` `REPLACE` `MERGE` `GRANT` `REVOKE`。

语句开头只允许 `SELECT`、`WITH`、`SHOW`、`DESCRIBE`、`DESC`、`EXPLAIN`、`PRAGMA`。注释和字符串字面量会先剥掉再检查，所以 `SELECT '-- DROP TABLE t'` 放行，`SELECT 1; DROP TABLE t` 拒绝。单独一个结尾分号可以。

`SHOW` / `DESCRIBE` / `DESC` / `EXPLAIN` / `PRAGMA` 无法套进子查询，因此不经过限行包装器，按原句执行（它们本身条数有界）；结果溢出时仍会报 `RESULT_TRUNCATED` 并在客户端裁掉多余行。`SELECT` / `WITH` 仍走包装器，包装前会剥掉注释，所以结尾写 `-- note` 不会把右括号吃掉。

拒绝时退出码 1，stderr 为 `error: READ_ONLY_VIOLATION <reason>`。

**这条规则只挡关键字，不挡函数调用。** `SELECT pg_terminate_backend(pid) FROM pg_stat_activity`、`SELECT pg_read_file('/etc/passwd')` 都能通过。注册的数据源必须使用只读权限的账号，并收回文件 / `PROGRAM` 类权限；这道门禁是防误写的保险，不是安全边界。

MongoDB 文档查询走独立规则：拒绝 `$out`、`$merge`、`$where`、`$function`、`$accumulator`（含嵌套子管道），其余管道阶段放行。真正的写边界仍是只读 MongoDB 账号。`--language mongodb` 必须配 `--document <json>`；SQL 数据源不能传 `--language mongodb`，MongoDB 数据源不能传 SQL 位置参数。

## 支持的 dbtype

MongoDB 的 `/schema` 是 lazy 的：只返回 collection 名，字段用 `schema <collection>` 再取（服务端 `$sample` 最多 100 条文档）。collection 名按原样处理，允许点和 Unicode。

| dbtype | 行为 |
|---|---|
| `mysql` | 已实现，已对真实 MySQL 8.4 实测 |
| `sqlite` | 支持只读文件，使用 `main` 命名空间 |
| `postgresql` | 已实现，已对真实 PostgreSQL 16 实测 |
| `clickhouse` | 已实现，交付冒烟跑过真实实例 |
| `sqlserver` | 已实现（未对真实实例实测）；忽略 `--schema`，catalog 跟连接走 |
| `doris` | 走 MySQL 协议，没有单独验证 |
| `hive` | 走 MySQL 协议，没有单独验证 |
| `oracle` | `400 DATASOURCE_DBTYPE_UNSUPPORTED`，退出 1 |
| `mongodb` | 元数据支持（`test` / `tables` / `views` / `schema`）+ 只读文档查询（`query --language mongodb --document`） |

## 环境变量

| 变量 | 作用 |
|---|---|
| `API_GATEWAY_BASE_URL` | gateway 源站；实际请求 `{gateway}/ontology-platform/api` |
| `AOL_DB_PAGE_SIZE` | 默认 `--limit`，默认 2000，夹到 1..5000；非法值回落 2000 |
| `AOL_DB_TIMEOUT_SECONDS` | 默认 `--timeout`，默认 30，CLI 夹到 1..300；非法值回落 30。服务端执行时再夹到 120 |

## 库 API

```ts
import { createClient, loadRepoEnv, resolveConfig } from '@ontology/aol-db';

loadRepoEnv();
const client = createClient(resolveConfig());
const source = await client.resolveConnection('practice_clickhouse');
const tables = await client.listTables(source.id);
const columns = await client.describeTable(source.id, 'cycle_statistics', 'demo');
const result = await client.query(source.id, 'SELECT 1 AS x', {
  limit: 10,
  timeoutSeconds: 30,
});
```

`result.rows` 是行数组，`result.truncated === true` 表示还没取完。错误抛 `AolDbError`（`code`、`exitCode`）。

## 已知限制

- `POST /datasources/:id/query` 和其它数据源端点一样**没有应用层鉴权**。谁能访问 API 端口，谁就能对已登记的数据源跑只读 SQL 或 MongoDB 文档查询并读到结果。部署时要限制网络（私网、网关或 NetworkPolicy）。只读规则挡住的是写语句，不是数据被读走。
- `mysql`、`postgresql` 的元数据 SQL 和外层行数限制已对真实实例验证；`sqlserver` 只有单测。
- SQL Server 忽略 `--schema`。
- `query` 为了套上行数上限会包一层外查询，内层 `ORDER BY` 只是尽力保留。
- `query` 的 `columns[].type` 可能是空串；ClickHouse 的 64 位整数在 JSON 里可能是字符串。
- `config set` 不更新已有记录。口令以明文提交给平台，跨机部署应走 TLS。

## 开发

```bash
npm run test:aol-db
npm run build:aol-db
```
