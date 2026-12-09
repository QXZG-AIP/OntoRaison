# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

中文版本：[CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)

## [Unreleased]

### Changed

- **Single entry skill `aol`**: `aol-editor` is renamed to `aol` and becomes the only entry point for first use, editor access, feature questions, and object lookup. The other eight skills ship inside the `aol` package as sub-skills and keep their original triggers. The installer removes the legacy `aol-editor`, the early `ontology-*` directories, and the eight pre-merge sub-skill directories by name on install and uninstall; a `skills/aol` directory this installer did not write (no `.ontology-checkout` inside) is kept with a note unless `--force` is set.
- **Skills merged into one install unit**: the nine skill directories become a single `aol` package; the eight sub-skills move to `skills/aol/subskills/<name>/` (each keeps its own `SKILL.md`, `references`, and `templates`) and the `aol-eq` script moves to `skills/aol/scripts/`. Sub-skills are no longer registered as separate skills: the entry resolves sub-skill names to in-package paths through the §9 routing table, and every sub-skill document carries the same reference convention. The installer's `MANAGED_SKILLS` is now just `aol`; the eight old names move to `LEGACY_SKILLS` so install and uninstall remove those directories by name. The checkout-pointer anchor becomes `skills/aol/SKILL.md`, sub-skills read `.ontology-checkout` from the matching depth, and the `aol-eq` launcher and test paths follow.
- **First-run onboarding**: a new first-use flow asks for the business question and where the data lives, computes a first pass, labels the inferred business definitions as guesses, and asks the user to confirm or correct them. The confirmed rules are recorded as an ontology (file-only data produces an ontology without a binding) and published; the editor then opens at `?ontology=<id>`. Data-location questions use business wording (business system / files / a colleague / no data yet) and stay free of database terms.
- **Installer recommendation**: the post-install message now suggests asking a business question directly; 【let's do a data analysis】 remains an optional phrasing. `AGENTS.md`, the README files, and the development guide use the same wording.
- **Exit status when no host is detected**. Automatic host detection now exits with status `1` instead of `0` when no host is found. It exits before installing npm dependencies or building the project. Automation that only prepares the platform should pass `--no-skills`. To install skills for a specific host, pass `--tool <host>`.
- **Installation verification and rollback**. The installer stages and verifies the new skill package, checkout pointers, and shared CLI launchers before replacing the installed files, then verifies them again. A failure rolls back the entire install across the selected hosts. If recovery is interrupted or blocked, rerunning with the same installation settings first attempts recovery. A successful install with temporary files still pending cleanup reports a warning and exits with status `0`.
- **Windows Node.js MSI fallback**. `install.bat` downloads and runs the MSI in one PowerShell invocation, checks the actual installer exit code, and attempts to remove the temporary download directory after both success and failure.

### Fixed

- **Legacy skill directories are included in the upgrade transaction**. The installer matches the published legacy directory names, including `skills/aol-db`, even when their `SKILL.md` was edited or deleted. If an old directory cannot be moved, for example because a Windows host has it open, the entire upgrade fails and exits with status `1`. The installer reports the path and attempts to restore all selected hosts. Close the app holding the directory open and rerun the same command.
- **An unrelated `aol` directory is no longer overwritten silently**: install and uninstall first check for the `.ontology-checkout` this installer writes. A `skills/aol` directory it did not write is kept with a note, and replacing it requires `--force`, matching how launchers and the host checkout pointer are protected. Installs made before the merge have no such file; they are recognized by their `SKILL.md` name, an `OntoRaison`/`AOL` description, and in-package `references/` / `evals/` folders, so they are not refused.

## [0.4.0] - 2026-12-03

Fourth public release on GitHub. Open-source governance lands on the default branch, the editor keeps drafts locally with conflict handling, practice cases ship as Node built-in SQLite files, and ontology files may declare an advisory `aolVersion`.

### Added

- **GitHub open-source governance**: official repository is [QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison); added CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, open-source readiness and dependency-license docs, GitHub Actions CI, and Issue/PR templates.
- **`aolVersion` support**: ontology files may declare the optional AOL core spec version (strict semver, advisory). Both bundled schema copies accept it and check its format, `@ontology/aol-validator` exposes it as `AolDocument.aolVersion`, and the language skill documents the field. It stays out of the ontology REST metadata, bindings, and reasoning.
- **Aliases in the workspace**: class and metric aliases (AOL v0.9) are now visible and editable. The sidebar shows them as tags under the entity name, sidebar search matches them, and the detail panel edits them with a tag input (Enter, comma, or blur adds; Backspace or ✕ removes; blanks and duplicates are dropped). An empty list removes the `aliases` key because AOL rejects `aliases: []`; the panel is read-only for external classes and legacy-metric documents. The new-entity and metric dialogs carry the same alias field in their basic information.

### Changed

- **Skills start the platform through the host background task**: all skills now follow `aol-editor` §0.2 and run `node "<repo-root>/scripts/dev.mjs" local` through the host's managed background-task facility instead of wrapping it in `Start-Process` or `nohup`. Startup no longer relies on a bare `start.bat`; health checks run in a new command.
- **Loopback defaults match the API bind**: local `aol-db`, the Vite `/api` proxy, and agent skill fallbacks use `http://127.0.0.1:<port>` instead of `localhost`. This avoids Windows resolving `localhost` to `::1` while the API listens only on IPv4 loopback.
- **Editor skill resolves its checkout once**: `aol-editor` now resolves the repository root with the same `.ontology-checkout` rules as `aol-guide` before probing the platform. It no longer scans the disk, walks host skill directories, or clones from GitHub to find the repo. A running platform opens immediately; otherwise it starts once and polls health every second for at most 45 seconds. It does not install, build, or clear caches on its own.
- **Editing delegates to `aol-creator`**: `aol-editor` now routes existing-ontology model changes to the creator's edit mode instead of keeping its own baseline, diff, write, and read-back workflow. The creator owns draft and publish writes, version checks, and read-back; the editor keeps platform entry, object lookup, data-source management, and usage answers.
- **Drafts are local until an explicit save**: the editor no longer `PUT`s the working copy every 800 ms. Unsaved ontology, products, and binding drafts are written to browser `localStorage`; Publish, the Inspector save, and Ctrl+S still write to the server as before.
- **Drafts survive refresh and navigation**: leaving for the chat page, switching to datasources, changing ontologies, or reloading restores the cached draft. When the remote revision also moved, a `aol.yaml` / `binding.yaml` diff asks whether to keep the remote or cached version; an unchanged remote restores the cache silently.
- **Remote changes are split by local state**: polling compares `revision` and the new `bindingRevision`. A clean editor applies remote changes silently; a dirty editor opens the conflict dialog instead of overwriting. Publish `409 REVISION_CONFLICT` reuses the dialog and retries once with the latest revision when the cached side is chosen.
- **Layout and viewport persistence**: view/graph/product/metric-layer state and the text/binding tab are saved per ontology; zoom and translation are saved per `ontologyId + layer + product`; the collapsed sidebar is persisted. Node positions, sidebar width, and Inspector width keep their existing keys.
- **Practice databases now use Node's built-in SQLite**: the two packaged cases no longer bring up Postgres—Docker `postgres:16` when available, embedded Postgres otherwise. `up.sh` / `up.bat` generate `data/datasources/examples/<case>.sqlite` with Node's built-in SQLite, then register and test a `sqlite` datasource whose `connection.database` is a repo-relative path. That removed `scripts/{config,db,engine,env,register,down,sql}.mjs`, `package.json` / `package-lock.json`, and the `engine` / `env` / `register` tests; seeding and registration now live in `examples/practice-database.mjs`. Nothing listens on `127.0.0.1:55432` / `55433`, the first `up.sh` no longer downloads the ~60 MB embedded Postgres, and `down.sh` is a placeholder that keeps the database file. A Postgres practice datasource left on the platform is recognized and replaced with the SQLite file on the next `up.sh`, while a same-named but unrelated connection stops with a conflict error.

### Fixed

- **Docker stack records its ports**: `start.sh docker` now writes `.dev.local.ports` and `stop` removes it, so `aol-db` and agent skills follow the container stack when no explicit API target is configured.
- Unsaved edits no longer disappear after returning from the chat page or refreshing.
- Remote conflicts no longer end in a toast with no way to keep editing.
- Switching ontology or the text/graph tab no longer resets the canvas viewport.
- Publishing a restored browser draft no longer sends a stale binding version: the ontology version moves above the highest known remote version and the binding's `boundOntologyVersion` follows it.
- The conflict dialog normalizes both ontology sides with the editor formatter before comparing, so formatting-only differences no longer appear as content changes.

## [0.3.0] - 2026-11-23

Third documented release (see [docs/releases/v0.3.0.md](docs/releases/v0.3.0.md); no git tag on the public history). Every product view becomes an editing surface, a second runnable practice case ships with a reference walkthrough, and one host registry now drives installation for twelve agent hosts. The editor gets its own agent skill, `aol-creator` opens the editor on invocation, and the local stack stops assuming ports 3088 / 3091.

### Added

- **`ecom-channel-review` practice case**: `examples/ecom-channel-review` adds a second packaged case — a fixed-seed e-commerce dataset that rebuilds schema `ecom_sim`, loads it, and registers the read-only datasource `ecom-channel-review`. `up.sh` / `up.bat` use Docker `postgres:16` when `docker info` succeeds and an embedded Postgres otherwise, listen on `127.0.0.1:55433`, and record the engine in `.engine` for `down.sh` / `down.bat`; `ECOM_REVIEW_ENGINE=docker|embedded` forces one. The bilingual brief, scenarios, and walkthrough guide carry the reference answer, while tests lock the story: only one channel misses its target, the channel with the highest refund rate still meets its target, the whole gap comes from one category stocking out mid-month, gross order value hides it, and the precomputed average price is not the settled order value. Both READMEs contrast the answers with and without an ontology.
- **`aol-editor` agent skill**: a usage and editing entry point for OntoRaison. It answers what the platform does and how to use it, opens the editor at the right view (`?ontology=`, `&focus=`, `?tab=datasources`), and edits existing ontologies, datasources, and bindings only with explicit write authorization, dependency checks, and read-back verification. Its boundaries hand new ontologies to `aol-creator`, analysis to `aol-analyzer`, and read-only queries to `aol-db`. `MANAGED_SKILLS` now ships eight skills.
- **Host registry**: `scripts/hosts.mjs` is the single source of truth for each host's user-level skills root, with id, aliases, override environment variable, overlapping roots, and the vendor documentation URL. It covers `claudecode`, `hermes`, `cursor`, `workbuddy`, `dsh`, `agents` (Codex CLI, also read by DSH and Gemini CLI), `gemini`, `copilot`, `trae`, `trae-cn`, `qwenwork`, and `qwenwork-intl`. `--hosts-json` prints the table, auto-detection skips a host whose root overlaps one already selected, and `AGENTS.md` tells in-repo agents to append a row for a host that is not listed.
- **Guided first run in the workspace**: an empty workspace offers a practice case, file import, and creating one from scratch. The practice-case dialog imports `examples/assembly-line-sim/case.yaml`, explains that opening it does not start the database, and copies a prompt that hands the case to the installed skills. A draft now states why it cannot be published yet — invalid ontology YAML, invalid binding format, bindings still loading, or no changes to publish — instead of only disabling the button. Importing a file with no ontology selected creates the ontology and opens it.
- **Editable product views**: views are filtered slices of the same model, so they now share the canvas tools, the selection inspector, and the keyboard shortcuts. An entity created while a view is open joins that view; membership follows renames and is pruned when an entity disappears through delete, undo, or import; selecting a target that already lives in the open view stays there. The metric layer is filtered to the view's own classes, so orphan metric and standard nodes no longer stack in the canvas corner. The app logo ships as the favicon, in the ontology sidebar header, and as a smaller mark in the collapsed rail.
- **Canvas tools and overview**: auto-layout, fit, and zoom move into a compact cluster at the bottom-right of the canvas; the metric layer and add become icon buttons in the top bar, where add opens an on-demand row of `+ entity` / `+ metric` / `+ standard`. The context menu always offers the same three adds and is dismissed by an outside click or Escape. In All Views, a coral ring marks covered entities, the banner gains the same controls as a single view, entering clears the entity selection, and the canvas is editable.
- **Auto-layout quality**: the layout ranks candidate arrangements by crossing count, keeps disconnected nodes close to the main graph, and adds spacing so branches fan out instead of folding back; new layout tests compare the chosen arrangement against the candidates it rejected.
- **Studio palette and readability**: a low-chroma Morandi token scale and CSS variables recolor the canvas, entity sidebar, publish button, status badges, forms, dialogs, login, and datasources. Sidebar names keep more width with the English suffix shrinking, and truncated names reveal the full text on hover. The ontology info entry becomes an icon button next to the ontology picker.
- **Port discovery for the local stack**: when 3088 or 3091 is taken, `./start.sh` scans forward up to 60 ports, writes the chosen API and Web ports to `.dev.local.ports`, and injects `DEV_API_PORT` / `DEV_WEB_PORT`. The API, the Vite proxy, `aol-db`, and the example scripts all follow that file, and `./stop.sh` removes it.
- **User-facing documentation**: a bilingual README, animated ontology/instance diagrams, three screen-recorded walkthroughs (install, ontology, datasource), a copyable OntoRaison installation prompt with agent handoff instructions, the agent host table, the port fallback contract, and the "cognitive layer" positioning.

### Changed

- `./install.sh` / `install.bat` are driven by `scripts/hosts.mjs` instead of per-host branches. `--tool codex` and `--tool agents` both install to `~/.agents/skills`; `--tool traecn`, `--tool qwenworkcn`, and `--tool qwenwork-global` are aliases of the corresponding hosts; each host's root can be overridden through the table's environment variable. Non-interactive detection installs every host whose directory exists, except an `overlaps` host when a host that reads the same directory is also present.
- `aol-creator` is now 3.3.0: every invocation brings the platform up and opens the editor page before modeling begins, preferring a host-native preview or tab and falling back to the OS browser, with a clickable link as the last resort. It reuses the `.dev.local.ports` contract for the API and Web ports.
- All eight skill `description` fields were rewritten to the what / when / do-not shape — unquoted, no colon-space, no angle brackets — with procedure text moved back into the skill bodies.
- `aol-db` resolves its API base URL from `.dev.local.ports` when neither an explicit API target nor `API_GATEWAY_BASE_URL` is set, before falling back to `http://localhost:3088/api`, so it follows a platform that started on shifted ports.
- New metric, standard, class, and relationship dialogs show localized placeholder hints instead of prefilled content. Metric creation falls back to the first entity class when the referenced fact class is missing and errors when no entity class exists. Save status moves into the version selector with truncation and a tooltip, and the sidebar's ontology text actions become icon buttons.
- Web tests use `jsdom` `^29.1.1` (engines `^20.19.0 || ^22.13.0 || >=24.0.0`) instead of `^30.1.3` (`^22.22.2 || ^24.15.0 || >=26.0.0`), matching the Node floor the installers enforce (`22.13`). On Node 22.13–22.21 and 24.0–24.14, `npm install` no longer prints `EBADENGINE` warnings for `jsdom`, `@asamuzakjp/css-color`, `@asamuzakjp/dom-selector`, and `w3c-xmlserializer`; the web vitest suite passes on Node 22.13.0 and 24.14.1.
- `scripts/install.test.mjs` now fails when `install.sh` / `start.sh` / `install.bat` / `start.bat` disagree on the Node floor, or when any required dependency in `package-lock.json` declares an `engines.node` range that floor does not satisfy — the gate can no longer accept a Node version npm warns about.
- `npm run test:examples` covers both practice cases, including the e-commerce dataset, SQL, environment, engine, registration, and case tests.

### Fixed

- Floating tooltips reposition on scroll and zoom and stay linked to their anchor; tooltips dismiss on click instead of waiting for blur. Collapse-all is disabled while a search is active, external links are centralized, and the default collapsed sidebar width is reused.
- Narrow layouts keep the canvas toolbar on one scrollable row with compact controls, and icon-only file and canvas actions have tooltips. Datasource names are consistent in both languages.
- The web type-check passes for tests and `d3-force`: missing shim and hook types are exported, mutation `onError` signatures, the relationship binding panel guard, and `classNameFromSelection`'s union handling are corrected.
- The Studio mock ontology no longer carries the deprecated `subclassOf` key.
- The dead product thumbnail generation chain is removed and the graph visual model and view-count helpers are simplified.
- `assembly-line-sim` reads the shifted API port from `.dev.local.ports` instead of hardcoding 3088.

## [0.2.0] - 2026-11-19

Second documented release (see [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md)). An ontology now publishes together with the binding content that shipped with it, the workspace edits bindings next to the graph, and a unified installer puts the whole skill-driven workflow on any host — TypeScript AOL validator, read-only datasource CLI, virtual ABox querying, analysis skill, and a packaged practice case.

### Added

- **AOL validator (`@ontology/aol-validator`)**: TypeScript port of the `ontology-specification` Python `aol-validator` (package 0.1.0, AOL spec v0.9.0 / data-binding v0.7.0) — bundled JSON Schema 2020-12 structural validation, 42 semantic rules (19 ontology `R*` + 23 binding `B*`), an `aol-validate` CLI (`text` / `json` output), and a library API with path-based entry points mirroring the Python tool plus in-memory variants (`validateContent` / `validatePairContent`) that never touch the disk. The port syncs manually with the Python source; rule tables and known message-level differences are in `tools/aol-validator/README.md`.
- **Datasource CLI (`@ontology/aol-db`)**: `aol-db` command surface (`connections`, `tables`, `views`, `schema`, `query`, `test`, `config set|list|show|delete`), a read-only guard that rejects writes before any request, server-side row and timeout caps with a `warning: RESULT_TRUNCATED` notice, a library API (`createClient`), and an agent skill at `skills/aol-db`.
- Datasource API gained four endpoints — `GET /api/datasources/:id/tables`, `GET /api/datasources/:id/views`, `GET /api/datasources/:id/columns`, and `POST /api/datasources/:id/query`. Root `npm test` / `npm run build` include `@ontology/aol-db`.
- **Draft and publish endpoints**: `PUT /api/ontologies/:id/draft` and `POST /api/ontologies/:id/publish`. A publish records a version whose `publishedVersion` is the ontology version and whose immutable `bindingSnapshot` holds the binding content that shipped with it (both drivers persist the snapshot; SQLite migrates existing files in place).
- **Workspace data bindings** (editor enhancements, three release batches):
  - Up to `d8d5cb6`: the ontology workspace edits data bindings next to the graph — per-class binding editor, property→column sync, binding import preview, and a reworked sidebar / inspector / selection rail.
  - `d8d5cb6..2d21855`: a class or relationship binding source may be a table, a view, or a named query; relationship bindings are edited on the graph; ontology side panels are resizable and the add actions are simpler.
  - `2d21855..a5c1d60`: the editor reads AOL v0.9 aliases, relationship properties, and relationship-binding bridge / props; relationship properties are checked against live columns; class properties format as block YAML; the workspace can change a bound table and remove unused bindings on save. Structural checks still go through `@ontology/aol-validator`.
- **Binding write validation**: every mapped column is checked against the live datasource (`listTableColumns`) — a missing datasource/table/column or a mismatched type family rejects the save with the column list redacted.
- Datasource connections accept an optional `schema` (PostgreSQL `search_path`) that is exposed by the API, honored by the drivers, and used by PostgreSQL introspection — with `current_schemas(false)` when unset instead of a hard-coded `public`.
- **Web deep links**: the workspace opens the ontology named in the page address, so a publish link lands on the ontology that was just published.
- **Host checkout pointer**: installing skills writes `<host root>/.ontology-checkout` with this checkout's absolute path. `aol-guide` reads that file when the workspace is another project.
- **Unified installer**: `./install.sh` / `install.bat` bootstrap Node `>= 22.13`, run `npm install`, build `shared` / `aol-validator` / `aol-db`, and create `.env`. `--tool claudecode` (alias `claude`), `--tool hermes`, `--tool cursor` (alias `cursor-agent`), `--tool workbuddy`, and `--tool dsh` (alias `deepseek-harness`) copy the `aol-creator`, `aol-analyzer`, `agent-ontology-language`, `aol-data-binding`, `aol-db`, and `aol-virtual-abox` skills into the matching user skill directory and write `aol-validate`, `aol-db`, and `aol-eq` launchers into the user bin directory. With no `--tool`, only hosts whose `~/.claude`, `~/.hermes`, `~/.cursor`, `~/.workbuddy`, or `~/.dsh` directory already exists get the skills. On Windows the Cursor skills directory is `%USERPROFILE%\.cursor\skills`, the WorkBuddy one is `%USERPROFILE%\.workbuddy\skills`, and the DeepSeek Harness one is `%USERPROFILE%\.dsh\skills` (`DSH_HOME` overrides that root). `--uninstall` removes only the skills and commands this installer wrote, keeps the shared launchers while another host still uses them, and removes a managed `.ontology-checkout`; a pointer it did not write is kept unless `--force` is set.
- **`assembly-line-sim` practice pack**: `examples/assembly-line-sim` ships a learner brief, scenarios, a fixed-seed assembly-line dataset, and a one-command practice database. `up.sh` / `up.bat` use Docker `postgres:16` when `docker info` succeeds and an embedded Postgres otherwise, rebuild schema `assembly_sim`, load the seed, and register the read-only datasource `assembly-line-sim` on the platform; `down.sh` / `down.bat` stop the engine and leave the datasource. Tests lock the story — one line and one shift miss the planned output for a reason the data supports, with a decoy station.
- **`aol-guide` agent skill**: a guided path through a packaged case. It discovers `examples/*/case.yaml`, prepares the local platform after the user agrees, then hands the brief to `aol-creator` and the analysis question to `aol-analyzer`. The first case is `assembly-line-sim`. `MANAGED_SKILLS` now ships seven skills.
- **`aol-virtual-abox` agent skill, ported from `ontology-specification`**: virtual ABox / OBDA-style querying over a bound ontology without materializing instances. It runs entirely on this repo — ontologies and bindings come from local files or the platform REST API (`GET /api/ontologies/:id`, `/:id/bindings`, version `bindingSnapshot`), generated SQL is read-only and runs through `aol-db`, and rows are interpreted as virtual instances via three result templates. The SQL recipes (R1a–R3b) are rewritten for this repo's CLI: no parameter binding (`:name` / `%(name)s` / `?` reach the database verbatim and fail with `DRIVER_ERROR`), `LIMIT` must live in the SQL because `--limit` only truncates, and every projected column in a JOIN needs its own alias because duplicate output names are rewritten or rejected depending on the backend. The dialect table drops SQLite for PostgreSQL / MySQL / ClickHouse / SQL Server. `MANAGED_SKILLS` now ships five skills.
- **`aol-analyzer` agent skill**: ontology-driven data analysis and diagnostic drill-down over bound AOL models, orchestrating `agent-ontology-language`, `aol-virtual-abox`, and `aol-db`. It defines a four-stage analytical workflow (semantic grounding & track routing → V1–V6 preflight & G1–G5 metric guardrails → multi-step virtual ABox execution via Patterns A1–A4 → structured Markdown/JSON synthesis), covering both declared `metrics`/`standards` and ad-hoc class aggregations, non-additive roll-up guards (`avgCycleSeconds`, ratios), CTE fan-out prevention, and Track C handoff for class `functions` / external statistical libraries. `MANAGED_SKILLS` now ships six skills.

### Changed

- `./start.sh` / `start.bat` no longer install Node, dependencies, or `.env`. When Node or a build artifact is missing they point at `./install.sh` / `install.bat` instead of installing it themselves.
- Skill documents now call the installed `aol-validate`, `aol-db`, and `aol-eq` commands, which work from any working directory; `npx` remains the documented fallback inside the repo.
- **`aol-creator` agent skill**: the five-stage domain-modeling workflow (collect → probe → draft ontology → iterate → conditional data binding) runs entirely on this repo. Validation uses `npx aol-validate` (42 rules), datasource probing uses `npx aol-db connections|tables|views|schema|query`, artifacts land in `ontologies/`, and Stage 5 persistence uses `POST /api/ontologies/:id/publish` — the ontology and its binding are frozen into one immutable version. Comparison against an already-published version uses `skills/aol-creator/scripts/aol-eq.mjs`. The `aol-data-binding` companion skill documents the `props` edge-property rules (B28–B33), states that `B26` was deleted, and describes the platform datasource registry.
- **AOL validator** synced with the `ontology-specification` Python source (core spec v0.9.0 / data-binding v0.7.0): `relationshipBindings.<rel>.props` edge-property mappings now parse and validate (B28–B33), B26 was removed (relationship endpoints may be `instantiable: false` concept classes), and the registry is now 42 rules (19 `R*` + 23 `B*`). Rule IDs, severities, messages, contexts and locations match the Python validator on the ported fixtures.
- API ontology/binding validation now runs through `@ontology/aol-validator` (validate endpoints and the create/save paths), and it passes the full 42-rule AOL semantic set instead of the previous structural subset; content accepted before can now fail. Root `npm test` runs the validator suites alongside api and web.
- Blocking narrowed to error severity (U6): findings of severity `warning` (e.g., R22 array without `items`, B7 required property not mapped) come back in `issues` with `ok: true` and no longer 400 on create/save.
- Class-level `displayName` is no longer enforced server-side — the bundled schema treats it as optional, matching the validator source spec.
- Ontologies created from non-ASCII display names now store an ASCII-normalized module key in the content `ontology:` field, keeping generated documents schema-valid (including collision retries).
- New rule messages and pair-skip warnings are English-only; they have no web localization mapping yet and display verbatim.
- Datasource credential writes now require `DATASOURCE_ENCRYPTION_KEY` (or `DATASOURCE_ENCRYPTION_KEY_FILE`): credentials are stored as `v1:` AES-256-GCM ciphertext, a reused unchanged value must already be ciphertext (`PLAINTEXT_CREDENTIAL` otherwise), and a missing/invalid key fails the write with `503 MISSING_KEY`.
- Concurrent datasource creates are serialized so the row-derived `data-source-NNN` allocation cannot hand two requests the same id.
- `test:api` provides a default `DATASOURCE_ENCRYPTION_KEY`; specs that assert a missing or invalid key still clear it themselves.
- The bundled binding schema's `datasources.<D>.connection` description now names this platform's datasource registry (description text only — `type`, `minLength` and `pattern` are unchanged, and the connection contract tests still pass). The intentional wording difference from the upstream schema is noted in `tools/aol-validator/README.md`.
- Web package builds force `NODE_ENV=production`. This fork still disables every pipeline with `workflow: when: never`.
- The property auto-import plan document came with the same sync.

### Fixed

- aol-db hardening after a review against real ClickHouse, MySQL 8.4 and PostgreSQL 16 instances:
  - `SHOW` / `DESCRIBE` / `DESC` / `EXPLAIN` / `PRAGMA` used to be whitelisted and then always failed with a syntax error, because the row-cap wrapper wrapped them in a subquery. They now bypass the wrapper; `SELECT` / `WITH` are still wrapped.
  - The row-cap wrapper strips comments first, so a trailing `-- note` no longer swallows the closing parenthesis.
  - PostgreSQL `schema` is validated as a plain identifier before it is interpolated into `options=-c search_path=…`; previously a space in `--schema` appended arbitrary server settings.
  - A ClickHouse error raised mid-stream (for example a timeout) arrives as a `{"exception": …}` row; it is now `502 DRIVER_ERROR` instead of a successful result whose last row is garbage.
  - Duplicate output column names now raise `400 AMBIGUOUS_COLUMNS`. PostgreSQL silently kept only the last duplicate and MySQL failed with its own driver error, so the same query behaved differently per backend.
  - `POST /datasources/:id/query` with a non-string `sql` returns `400 INVALID_INPUT` instead of `500`; unexpected datasource failures now use `INTERNAL_ERROR` rather than `WRITE_FAILED`.
  - The aol-db CLI's HTTP timeout now outlasts `--timeout` (previously a query slower than 30s was misreported as `API_UNREACHABLE`), and a real local timeout is a distinct `API_TIMEOUT`.
  - aol-db `--format table` no longer redacts query rows (`--format json` never did), a `--limit` above 5000 prints `warning: LIMIT_CLAMPED 5000`, and piping the CLI into `head` exits 0 instead of crashing with `EPIPE`.
  - `aol-db test` now exits 1 when the probe reports a failure, matching design M10's "runtime error → 1"; scripts no longer have to parse `failed:` out of stdout.
  - `aol-db config set --uri` is rejected up front for any dbtype other than `mongodb` (`USAGE`, exit 2) instead of failing later with a misleading `INVALID_INPUT Host is required.`; `--help` and the README now spell out the two accepted forms.
  - `skills/aol-db/SKILL.md` was re-verified command-by-command against the built CLI. It now documents the full command surface (`views`, `test`, `config list|delete`), the real exit codes, `--limit` clamping, that `--json` has no effect on `query`, and two verified gaps: dotted table names (ClickHouse `.inner_id.<uuid>`) cannot be addressed by `schema`, and `schema` on a missing table prints nothing and exits 0.
- The PostgreSQL driver connects over SSL first and falls back to plaintext only when the server refuses SSL or the rule rejects encrypted clients. Servers whose `pg_hba.conf` allows only `hostssl` used to fail connection tests and schema reads with "no encryption" even with correct credentials; other errors, such as authentication failures, are returned without a second attempt.
- Publishing a version keeps its semantics: the `aol-creator` skill publishes Stage-4 revisions, a refused ontology link is kept, and a failed publish restores the unpublished version bump.
- The workspace keeps the selected ontology and its link when the list request fails or a row was just deleted, and keeps a new ontology selected while its row loads.
- Standard dialogs keep their size and placeholders stable instead of collapsing while they open.
- Tailwind and component styles are aligned across the editor after the workspace binding work.

## [0.1.0] - 2026-11-11

First documented release. OntoRaison shipped as a standalone, self-hostable monorepo and grew storage drivers and one-click delivery during the 0.x incubation below.

### Added

- **Ontology API** (`apps/api`): Express + TypeScript service exposing `/api/ontologies`, `/api/datasources`, ontology version/binding endpoints, and AOL instantiation (`/v1/aol/instantiate`, `/v1/aol/jobs/:id`).
- **Ontology workspace** (`apps/web`, React SPA): graph editor with class/property/relationship dialogs, version snapshots separate from the working copy, pinned ontology versions that bindings match to (per YAML version), datasource management, and instantiate-after-apply polling.
- **Pluggable storage layer**: shared storage ports (`packages/shared`) with two interchangeable drivers — SQLite by default via Node's built-in `node:sqlite` (zero external services, data in `data/ontology.db`), and MongoDB for the `ontologies` / `datasources` collections. Duplicate-key errors are mapped uniformly across drivers.
- **Cross-platform one-click start/stop**: `start.sh` / `stop.sh` (Linux/macOS) and `start.bat` / `stop.bat` (Windows) with `local` and `docker` modes on a shared `scripts/dev.mjs`. Clean machines need no preinstalled Node — the scripts bootstrap it (nvm per `.nvmrc` on Linux, winget with MSI fallback on Windows).
- **Docker delivery**: `docker-compose.yml` plus `Dockerfile` and `Dockerfile.web` run the API and web SPA on SQLite with no external database.
- **Tests**: Vitest suites for the API (storage contracts, versioning) and the web app.

### Changed

- Node floor raised to **>= 22.13** (required by `node:sqlite`); `.nvmrc` and the Docker images pin 24.16.0.
- Editor wording simplified for business users; ontology save errors are localized.
- Draft handling refactored so the editor no longer rebuilds on every draft change.
- Ontology, version, binding, and datasource endpoints no longer require a login token.

### Fixed

- The canvas reloads when another writer bumps the ontology revision; the viewport is kept where the user left it.
- Drawing a new relationship no longer opens the inspector.
- The product group dialog's create button stays visible and clickable.
- Remote synchronization error handling in the editor was hardened.

### Known limitations

- SQLite is single-writer: safe for single-host multi-process (WAL + `busy_timeout`); use the mongo driver for multi-replica deployments.
- `node:sqlite` is still an RC-grade API in supported Node majors.
- Datasource credentials are stored in plaintext in `data/ontology.db` (same on the mongo side; the API masks them only on read). The file is gitignored — never commit or share it.
- Version snapshot and ontology document are written in two steps, not one transaction: a crash can leave a "snapshot written, document not updated" state (identical on mongo).
- Public CI runs on GitHub Actions; equivalence tests for the mongo driver require a local test database (`MONGO_TEST_URI`).

[Unreleased]: https://github.com/QXZG-AIP/OntoRaison/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/QXZG-AIP/OntoRaison/releases/tag/v0.4.0
