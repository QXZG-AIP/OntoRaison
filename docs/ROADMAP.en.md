# OntoRaison Roadmap

> English version. 中文版本见 [ROADMAP.md](ROADMAP.md)。
> Per-release design details live in [feature-design-2026-12.md](feature-design-2026-12.md); the release record is [CHANGELOG.md](../CHANGELOG.md).

Ordered by user value ÷ effort. Every item ships on its own and shares no blockers with the others.

## v0.5 shipped (2026-12-23)

| # | Feature | One line | Depends on |
| --- | --- | --- | --- |
| 1 | **File ingest with auto-binding** | Users who only have Excel/CSV turn their first analysis into a lasting datasource, so later questions run through the ontology | none |
| 2 | **Version diff** | Compare two saved versions, honoring the README's "reviewable" promise | none |
| 3 | **Ontology health check** | One list showing unbound classes, metrics without standards, and pending calibers, with a health score | none |
| 4 | **Reverse generation (database → ontology draft)** | The P1 item long marked in `DEVELOPMENT.md`; design at `docs/property-auto-import-plan.html` | none (shares schema probing with 1) |
| 5 | **Analysis archive and re-run** | Keep a result with its caliber and SQL under the ontology so "why did the number change" has a baseline | none |

See [docs/releases/v0.5.0.md](releases/v0.5.0.md) and the 0.5.0 section of CHANGELOG.

Further out (not in v0.5): exposing an ontology as an MCP server, analysis report export, query audit log, multi-ontology search. Commercial capabilities (online sharing, search, enterprise storage) are not on this roadmap.

## v0.4 shipped (2026-12-03)

See [docs/releases/v0.4.0.md](releases/v0.4.0.md) and the 0.4.0 section of CHANGELOG.