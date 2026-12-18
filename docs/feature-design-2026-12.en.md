# v0.5 Feature Development Design

> The five features planned for v0.5: for each one, the current facts, the design goals (and what is deliberately out of scope), the data shape and API, the landing points on the API / editor / skill sides, acceptance criteria, and risks.
> **Status (updated 2026-12): all five features are implemented and pass the full test suite** — see the table below. This document stays as background and acceptance criteria; implementation details live in the code.
> 中文版本：[feature-design-2026-12.md](feature-design-2026-12.md).
> Release overview: [ROADMAP.md](ROADMAP.md).

| # | Feature | Status | Main landing points |
| --- | --- | --- | --- |
| 1 | File ingest with auto-binding | ✅ done | `POST /datasources/import` (`modules/datasource/ingest.ts`) + `@ontology/shared/csvSqlite` (node-only subpath export; the web bundle never pulls `node:sqlite`) + `aol-db import <file.csv>`; the Datasources tab has an import entry (`CsvImportDialog`, the empty-state file card is clickable); skill exit in `aol-analyzer/references/file-mode.md` §2.1 |
| 2 | Version diff | ✅ done | `GET /ontologies/:id/versions/:a/against/:b` + `VersionDiffDialog` (pick two versions in history) |
| 3 | Ontology health check | ✅ done | frontend-only `diagnostics/health.ts` + `HealthDialog` + a toolbar button; zero new endpoints |
| 4 | Reverse generation | ✅ done | `POST /ontologies/generate/draft` (pure `modules/ontology/reverse.ts` + real schema reads); drafts pass `validateContent` with 0 errors; the workspace empty state has a "generate from database" entry (`ReverseDraftDialog`: pick datasource → coverage preview → create draft, never auto-published) |
| 5 | Analysis archive & re-run | ✅ done | new `ontology_analyses` table (sqlite DDL + mongo schema, contract tests in `storage.contract.spec.ts`) + `modules/analysis/` (`POST .../analyses/:id/rerun` re-executes read-only and diffs per cell); the Analyses tab carries re-run and a delta view (`AnalysisList`); the analyzer skill opens by looking for a comparable archive ("why did it change" re-runs first), and archives only with consent |

Every feature follows the same structure: **current state and gap → goals (and what we do not build) → data and API → landing points on three sides → acceptance → risks**. Each landing point is anchored to code verified while writing this document (storage ports, shared types, validator API, editor model functions); re-check them against the checked-out revision before implementing.

**Third polish pass (same month)**:

- **Metric trial run**: `MetricDialog` gains "Run once" — `packages/shared/src/metricSql.ts` generates one read-only aggregate per the virtual-ABox R3a semantics (first bound fact class as FROM, `Class.prop` dimensions grouped), executed through the existing `POST /datasources/:id/query`, previewing up to 20 rows. Without a binding it degrades to a hint, never a dead button; without a numeric column it falls back to `COUNT(*)` with its own error. A SUM/COUNT with no grouped dimensions renders as a labeled single figure. Six unit tests for the generator; the analyzer skill mentions the button once while the user edits metric calibers.
- **Query audit ring**: `modules/datasource/queryLog.ts` keeps an in-process ring (capacity 200, SQL clipped, failures keep their error code); `GET /datasources/_query_log` reads it newest-first with an optional `?datasource=<id>` filter. What `DEVELOPMENT.md` describes as "no application-layer auth, network boundary only" is now at least observable. The ring resets on restart by design — durable audit rows belong at the gateway. Four unit tests.
- **Failures no longer silent**: re-run and archive-delete failures raise toasts (previously `onError` only cleared state while a dedicated message went unused); a failed version-diff load is a recoverable card with retry and close buttons instead of a dead toast; deleting the archive being displayed clears its re-run panel; the analyses tab polls every 5s so agent-made archives appear without a refresh; the health dialog reads the same binding draft the editor shows; and caller-supplied analysis summaries are clamped to the computed shape before storage.
- **Guide manual**: the aol-guide user-manual structure mentions the version compare, health check and trial run in one sentence each.

Suggested reading order: the general principles first, then the features in order. Feature 1 is the only one of the five that needs **a new storage table**; the rest are read-side additions or reuse existing structures.

---

## General principles

1. **No new first-class concepts.** None of the five features introduces a new primitive: analysis archives hang under ontology + version (a sub-resource like confirmations and bindings), file ingest reuses the existing datasource and binding shapes, reverse generation produces standard `.aol.yaml` + `.aol.binding.yaml`. Semantics stay owned by `agent-ontology-language` as the single source of truth.
2. **No breaking contract changes.** New endpoints attach to existing router sections (`/ontologies/:id/...`, `/datasources/...`); error bodies keep each module's existing shape (`{ code, message }` or `{ code, message, hint }`). Nothing breaking.
3. **The open-source default stays read-only and local.** File ingest produces a read-only SQLite datasource (reusing the path rules in `apps/api/src/modules/datasource/sqlite.ts`: must live inside `SQLITE_DATASOURCE_ROOT`, and the platform database itself is rejected). Analysis archives execute no SQL of their own; they store text.
4. **Editor and skills each do their own job.** The user-facing flow belongs to `skills/aol/` (tone, confirmation rhythm, privacy wording — see `aol` §1/§7); the platform side only provides reliable reads and writes and never makes business decisions for the user. Before editing skill wording, grep the guard assertions in `scripts/install.test.mjs`.
5. **Tests follow the existing layering**: API side `*.spec.ts` (vitest, api config), model logic under `apps/web/src/components/Ontology/*.spec.ts`, skills/installer via `node --test`. Every feature needs at least one behavioural assertion, not just a snapshot.

---

## Feature 1 · File ingest with auto-binding (Excel/CSV → lasting datasource)

### 1.1 Current state and gap

- File-only users: `aol` §1.2 file mode computes the answer and the ontology can be stored, but there is **never a binding**. The next question falls back to a throwaway script (`skills/aol/references/first-run.md` order).
- Platform side: `readDatasourceSchema` / `listTables` / `listDatabaseSchema` already probe any supported database; the read-only SQLite datasource is already in use (the practice cases are built with `node:sqlite`, `examples/practice-database.mjs`).
- Editor side: a full toolchain for building class bindings from a live schema already exists — `generateOntologyBinding`, `suggestMappings`, `mergeClassBindingFromTable` (`apps/web/src/components/Ontology/binding/model.ts`), plus the `DatabaseSchemaTable` shape.
- **The gap is not capability, it is the entry point**: nothing turns a file into a platform datasource, and nothing orchestrates "fill the binding from this new datasource".

### 1.2 Goals

- One path turns Excel/CSV into a platform SQLite datasource and generates a binding draft for the confirmed ontology; the user reviews it once before publishing.
- Conversion runs inside the API process, without the `sqlite3` CLI and without extra services; the file is opened read-only.
- The file never enters the model context. The skill side keeps the existing discipline: never read a whole table into the conversation.

Out of scope: streaming large imports; ODBC-style connections; replacing the manual database registration path.

### 1.3 Data and API

New `apps/api/src/modules/datasource/ingest.ts` plus endpoints, all under the datasource router:

| Endpoint | Purpose | Key constraints |
| --- | --- | --- |
| `POST /datasources/import` | Upload Excel/CSV → generate the SQLite file, register the datasource, return the record and file name | `express.raw` or a custom body parser (today only `express.json({limit:'4mb'})` exists, see `apps/api/src/index.ts`); size cap as an explicit constant like `ONTOLOGY_IMPORT_MAX_BYTES`; **write to a temporary file then rename** (mirroring `fs.renameSync` in `examples/practice-database.mjs`) so no half-written file is ever visible |
| `POST /ontologies/:id/bindings/from-datasource` | Given a registered datasource and the ontology content, produce a binding draft (validated with the existing `inspectBindingForOntology`) | Generates only, never persists; returns `{ binding: { content }, validation }` |
| `GET /datasources/:id/schema` | Reuse as is | — |

**No storage change**: the product lands in the existing `datasources` table (`dbtype: 'sqlite'`, `connection.database` = file name). The `data/datasources` boundary is already enforced by `resolveSqliteDatasourcePath`; no new directory is needed.

**Excel parsing**: `apps/web` already depends on `fflate` (`transfer.ts`), but parsing .xlsx is not a dependency today. Without adding a dependency, the skill side needs CSV only (asking the user to save .xlsx as CSV — already the documented path in `data-intake.md`). If .xlsx support is wanted, the cheapest path is `fflate` (already present) plus a small `xl/worksheets/sheet1.xml` reader (~60 lines, outside the API dependency tree); it stays an optional extra, not the default.

**CLI entry**: `tools/aol-db` gains `import <file>`, closing the loop with `aol-db connections` (skills use the CLI, not raw HTTP). Put the core logic in a shared pure function (`packages/shared`: read CSV → build table SQL) so API and CLI both import it, mirroring the existing `sqlReadonly.ts` pattern.

### 1.4 Landing points

| Side | Where | What |
| --- | --- | --- |
| API | `modules/datasource/` new `ingest.ts`, extra handlers, two lines in `routes.ts` | Upload/register; errors follow `DatasourceError` + `classifyConnectionFailure` |
| Shared | `packages/shared/src/csvSqlite.ts` (new) | Pure functions: infer column types from CSV → `CREATE TABLE` + insert; row cap; encoding/GBK notices handled by the caller |
| Web | `components/Datasources/` gains a "import from file" card (same visual language as the empty-state options) | Upload → preview table/columns/rows → confirm registration |
| Web | `components/Ontology/binding/` reuses the existing `generateOntologyBinding` family | "Generate binding from this datasource" button |
| Skills | `aol` §1.2 gains an exit; `references/data-intake.md` gains the wording | Triggered when the user says "keep using this from now on"; show the table preview first |

### 1.5 Acceptance

1. `POST /datasources/import` accepts a CSV, returns 201 + datasource; `aol-db query "select count(*) from t" --connection <name>` reports the same row count as the file.
2. The datasource is unreachable outside `data/datasources/`; the platform database itself stays rejected (`resolveSqliteDatasourcePath` does not regress).
3. CLI `aol-db import` and the API produce the same registration for the same CSV (same schema and inferred types).
4. Three edge cases — empty file, header-only file, a column mixing numbers and text — each yield a clear error code and leave no orphan datasource.

---

## Feature 2 · Version diff

### 2.1 Current state and gap

- `GET /ontologies/:id/versions` lists versions, `GET /ontologies/:id/versions/:n` returns content; `VersionHistory.tsx` can switch to view one (read-only) and shows its note.
- The editor already has a **normalize + DiffEditor** implementation: `OntologyConflictDialog.tsx` formats both sides with `formatOntologyYaml` / `formatBindingYaml` and hands them to monaco's `DiffEditor`.
- Gap: users can view a single version but cannot **compare two versions**. The "what changed is obvious at a glance" promise in README/CHANGELOG currently means "paste both files into a diff tool yourself".

### 2.2 Goals

- In version history, pick two versions → open a diff (ontology / binding snapshot tabs, same format as the conflict dialog).
- The diff is a **read** capability: `GET /ontologies/:id/versions/:a/against/:b` returns both normalized texts; the frontend renders them. The server only normalizes and assembles — line diffing stays with monaco.
- Also return a small **semantic summary** of the change (classes / properties / metrics added, changed, removed), computed locally in the editor from `apps/web/src/components/Ontology/model.ts`'s `parseOntology`; the server need not participate.

Out of scope: no three-way merge, no graph-level diff in v0.5.

### 2.3 Data and API

`GET /ontologies/:id/versions/:versionNumber/against/:againstNumber`

```jsonc
{
  "version": { "versionNumber": 4, "changeDescription": "...", "createdAt": "..." },
  "against": { "versionNumber": 3, "changeDescription": "...", "createdAt": "..." },
  "ontology": { "version": "<normalized yaml>", "against": "<normalized yaml>" },
  "binding":  { "version": "<normalized yaml|null>", "against": "<normalized yaml|null>" }
}
```

Implementation reuses `versionService.ts`'s `toDetail` and a server-side equivalent of the frontend's `formatOntologyYaml` / `formatBindingYaml` (the frontend ones live in web and use the `yaml` package; the server uses `js-yaml`, already an API dependency — this keeps the web's 52 KB `model.ts` out of the API and keeps the normalization semantics identical to the conflict dialog: formatting-only differences are not changes).

### 2.4 Landing points

| Side | Where | What |
| --- | --- | --- |
| API | `versionService.ts` gains `getVersionAgainst(ontologyId, a, b)`; `documentHandlers.ts` gains a handler; `routes.ts` gains one line | Errors follow `{ code, message }` |
| Web | `VersionHistory.tsx` gains checkbox columns + a "compare" action; new `VersionDiffDialog.tsx` (thin, mirroring `OntologyConflictDialog`'s DiffEditor structure) | Locale keys added in both languages |
| Skills | `aol-creator` §2.1 step 5 ("show the diff") may point at the platform comparison; `aol` §5 gains one sentence: "version history can compare any two versions" | No existing wording assertions changed |

### 2.5 Acceptance

1. The `against` endpoint returns both yaml bodies for two real versions; two versions differing only in formatting normalize to identical text.
2. Selecting v2/v4 in the editor opens the dialog with monaco highlighting the real differences; switching tabs shows the binding snapshot diff.
3. Requesting a missing version → 404 with `{ code: 'NOT_FOUND' }` (existing convention).

---

## Feature 3 · Ontology health check

### 3.1 Current state and gap

- The 42 validator rules fire at **write time** (the save gate), but there is **no aggregate health view**: to learn "how far is my ontology from usable" the user reads the diagnostics panel issue by issue.
- The platform already holds three aggregatable facts: bindings (`bindings`), caliber confirmations (`confirmations` + `summary`), ontology stats (`stats` / `parseOntology`).
- Gap: quality problems beyond "structurally valid" (no binding, a metric without a standard, pending calibers, orphan terms) are not gathered into one actionable list.

### 3.2 Goals

One click produces a **per-domain checklist plus a total score (0–100)**, every item navigable (reusing `diagnostics/locate.ts`).

| Domain | Check | Target |
| --- | --- | --- |
| Binding coverage | A non-external class without a `classBindings` entry; a relationship without `relationshipBindings` | Class detail, Binding tab |
| Metric completeness | A `metric` without `judgedBy`; `derivedFrom` pointing at nothing | Metric tab |
| Caliber confirmation | `summary.pending > 0` (reuse the existing worth denominator; do not change the semantics) | Confirmation badge |
| Naming / orphans | Naming- and orphan-related validator warnings (R6 / R11–R13 / R18–R22 family) | Diagnostics list |
| Version state | `appliedVersionNumber` differs from head | Version history |

Everything is computed **locally in the frontend**: `runOntologyDiagnostics` already runs the full validator in the browser; binding coverage is a local comparison of `parseBinding` and `parseOntology`. Zero API cost, and no new authenticated surface in the open-source API.

Out of scope: no auto-fix, no quality trend charts, and warnings are never promoted to blocking errors.

### 3.3 Data and API

No new endpoint. `GET /ontologies/:id/bindings` (existing) + `GET /ontologies/:id/confirmations` (existing) + the draft content are all the inputs. Health-checking a **historical version** instead of the current draft reuses the existing version-content endpoints and stays local.

### 3.4 Landing points

| Side | Where | What |
| --- | --- | --- |
| Web | New `components/Ontology/diagnostics/health.ts` (pure function: draft + bindings + confirmations → `HealthReport`) with a `.spec.ts` | Functional and unit-testable; scoring weights as explicit constants |
| Web | A "health check" button in the top bar → `HealthDialog.tsx` list with per-item navigation | Reuses `DiagnosticList`'s navigation pattern and `uniqueIssues` |
| Skills | `aol` §5 or `features-tour.md` gains one sentence: "you can run a health check first to see what is missing" | The fixed 8-item tour list stays untouched (it has guard assertions) |

### 3.5 Acceptance

1. Against a fixture with a binding, a standard-less metric and `pending > 0`, the report returns at least one item in each of four domains and a score in a sane range.
2. A complete ontology (bindings complete, all calibers confirmed, zero warnings) scores full and returns an empty list.
3. Every item navigates to its panel or tab; unit tests cover the two core judgements ("unbound class", "orphan relationship binding").

---

## Feature 4 · Reverse generation (database → AOL draft)

### 4.1 Current state and gap

- `docs/property-auto-import-plan.html` already spells out the full "sync properties from a data table" design: class-to-table matching priority (bound first → unique normalized name → human choice), type mapping table, merge strategy (preview first, never overwrite).
- The P0 scope in `DEVELOPMENT.md` has carried `P1 读库 introspect → AOL YAML` as unfinished.
- Ready-made parts: `listDatabaseSchema` (full schema + primary keys), `readDatasourceTables/Views/Columns`, `suggestMappings`, `generateOntologyBinding`, plus `createEmptyOntologyYaml` and `deriveOntologyModuleName` (`modules/ontology/validate.ts`).

### 4.2 Goals

One **server-side draft endpoint**: given a datasource name, produce a candidate AOL ontology skeleton plus a binding candidate (neither persisted), handed to the user or the agent for review and then saved through the existing publish flow.

Matching strategy (as already written in the plan, now in code):
1. Class ↔ table: unique match after ignoring case, underscores and spaces (`normalizeIdentifier` already has that semantics in binding/model.ts).
2. Property ↔ column: same-name / underscore-insensitive match (`suggestMappings` already handles Chinese normalization and type-family checks).
3. Zero or multiple candidates land in `ambiguous[]` / `unmatched[]`; the caller (editor or skill) drives the human choice — **never guess**.
4. Type mapping follows the plan's table (text / number / boolean / time families, see `packages/shared/src/constants/binding.ts`'s `bindingTypeFamily`); unknown types become `string` flagged "needs review".

The output obeys `aol-creator`'s memory-isolation and `# TODO` discipline: reverse generation is *material*, not an ontology. Names carry their inferred status; descriptions stay empty or read "generated from table X, pending confirmation".

### 4.3 Data and API

`POST /ontologies/generate/draft`

```jsonc
// request
{ "datasource": "<registered name>", "schema": "optional namespace", "includeTables": ["optional whitelist"], "ontologyName": "optional displayName" }
// response
{
  "ontology":  { "content": "<AOL yaml draft>", "suggestedName": "..." },
  "binding":   { "content": "<binding yaml draft|null>", "datasourceAlias": "..." },
  "coverage":  { "tables": 30, "matched": 12, "unmatchedTables": [...], "ambiguousClasses": [...] },
  "warnings":  ["..."]
}
```

Nothing is persisted or published. Saving goes through the existing `POST /ontologies` + `POST /ontologies/:id/bindings`.

Safety: read-only, and only through `loadDatasourceConfigByName` (resolved by name — no arbitrary connection strings are accepted); metadata-reading paths only, never `checkReadonlySql`-adjacent writes.

### 4.4 Landing points

| Side | Where | What |
| --- | --- | --- |
| API | New `modules/ontology/reverse.ts` (generation + schema reading) + handler + route | The generator is a pure function `buildDraft(schema, opts) → {ontologyYaml, bindingYaml, coverage}`, unit-testable |
| Web | A fourth empty-state entry "generate from database" → a wizard in the style of `CaseGuideDialog` (explain → preview → confirm) | Preview reuses the existing ontology/binding preview components |
| Skills | `aol-creator` Stage 2 gains one option: with a registered datasource, offer "shall I sketch a draft from the database first, then we refine it?"; Stage 3's draft may originate there | The five-stage confirmation gates stay as they are |

### 4.5 Acceptance

1. Against the `ecom-channel-review` fixture (30 tables): more than 10 classes are derived, each with at least 3 property mappings, and zero type-family conflicts (`isTypeMismatch` false throughout).
2. The generated draft passes `node tools/aol-validator/dist/bin.js draft.aol.yaml` with 0 ERROR (structurally valid; semantics may keep TODOs).
3. The binding draft passes paired validation (`validatePairContent`) with 0 ERROR — the same gate as the human flow.
4. `unmatchedTables` lists exactly the tables that were not mapped.

---

## Feature 5 · Analysis archive and re-run

### 5.1 Current state and gap

- Analysis results exist only as `templates/analysis-report.md` / `analysis-result.json`, inside the conversation; once the chat is gone, so is the result.
- The platform has **no concept of an analysis record** at all. That leaves "what did we get last time for this question" unanswerable, and leaves the commercial narrative about version management without a landing point.
- Analysis is an idempotent read: fixed ontology version + binding + SQL = fixed result. So an archive freezes the inputs, and a re-run executes the archived inputs again.

### 5.2 Goals

- An `analyses` sub-resource under an ontology (peer to bindings and confirmations): `{ id, title, question, ontologyVersionNumber, bindingId, sql[], result{ summary, tables }, createdAt }`.
- What is stored is **inputs + a result summary**, not a full result set; the SQL is stored verbatim (that is the key to reproducibility).
- Re-run: execute the archived SQL read-only (reusing `checkReadonlySql` + `executeDatasourceQuery`) and return **the new result plus the difference against the archived one** (summary numbers compared).

Out of scope: no scheduling, no charts, no cross-ontology search, and no full result-set storage (the API must not become a data lake).

### 5.3 Data and API (the only new storage in this design)

New table `ontology_analyses` (sqlite + mongo implementations; the contract test goes into `storage.contract.spec.ts`, which states that both drivers must satisfy a case unchanged):

```
ontology_analyses(id, ontology_id, title, question, ontology_version_number,
                  binding_id, sql_json, result_json, created_by, created_at)
```

`AnalysisRepo` (list / findById / insert / softRemove), written in the same shape as `ConfirmationRepo` (including a duplicate check on `(ontologyId, title)`). The Storage port gains a field; the sqlite schema gains DDL; mongo gains a schema.

Endpoints:

| Endpoint | Purpose |
| --- | --- |
| `GET /ontologies/:id/analyses` | List (without the SQL body, so it stays cheap) |
| `POST /ontologies/:id/analyses` | Archive (body: title/question/versionNumber/bindingId/sql[]/result) |
| `GET /ontologies/:id/analyses/:aid` | Detail (with SQL) |
| `POST /ontologies/:id/analyses/:aid/rerun` | Re-run: execute archived SQL → compare → return `{ current, previous, delta }` |
| `DELETE /ontologies/:id/analyses/:aid` | Soft delete |

Re-running goes through the datasource module rather than reading databases from the analyses module: `loadDatasourceConfigByIdStrict` + `executeQuery` (already in `datasource/service.ts`). **A re-run never overwrites the archive automatically**: it returns the delta and lets the user decide whether to update the baseline.

### 5.4 Landing points

| Side | Where | What |
| --- | --- | --- |
| API | New `modules/analysis/` (service + handlers + types + index) | Reuses the datasource read-only execution; error body `{ code, message }` |
| Shared | `packages/shared/src/types/analysis.ts` + constants | `ANALYSIS_MAX_SQL = 20`, per-SQL length cap |
| Web | New tab `?tab=analyses` (extending `OntologyPageTab`) + list / detail / re-run components | The list shows "when it last ran and how the conclusion moved" |
| Skills | `aol-analyzer` gains a closing step: "shall I keep this method and result so we can compare next time?"; after archiving, give the link | Tone per §7: conclusion first, commands not volunteered |

### 5.5 Acceptance

1. Contract test: `storage.contract.spec.ts` covers analyses create/read/delete for sqlite and (with a URI) mongo, in the style of the existing repos.
2. Re-run fixture: the same SQL twice yields identical numbers → delta is all zeros; changing one column alias changes a number → delta reports that metric.
3. Every write path is preceded by `checkReadonlySql` (archiving SQL containing `UPDATE` makes the re-run fail with 400 READ_ONLY_VIOLATION).
4. No cross-ontology access: an analysis id belonging to another ontology → 404.

---

## Delivery order

```
Step 1: Feature 2 (version diff) — smallest, read-only; proves the "reuse components + locale + routing" rhythm
Step 2: Feature 3 (health check) — frontend-only; gives v0.5 a visible quality capability
Step 3: Feature 1 (file ingest) — first new endpoint plus a shared pure function, then the CLI right after
Step 4: Feature 4 (reverse generation) — shares schema-probing lessons with 3; the design doc is already written
Step 5: Feature 5 (analysis archive) — the only one touching storage, so it goes last; the MVP may ship sqlite + contract tests only
```

Each step closes the same way: code + a matching `.spec.ts` (at least one behavioural assertion) + CHANGELOG.md and CHANGELOG.zh-CN.md updated together + `node scripts/install.test.mjs` when `skills/aol/` was touched.

### Boundary with the commercial edition

All five features live inside the open-source default: no user system, no online sharing, no search. The commercial differentiators (sharing, search, enterprise storage) are implemented by the private deployment as a service layer above the API; this roadmap reserves no interface for them.
