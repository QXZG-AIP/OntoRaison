# Contributing

Thank you for your interest in [OntoRaison](https://github.com/QXZG-AIP/OntoRaison). This document explains how to file issues, open pull requests, and follow project conventions.

Chinese version: [CONTRIBUTING.md](CONTRIBUTING.md)

## Before You Start

1. Read [README.en.md](README.en.md) for overview and quick start.
2. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for development setup; [AGENTS.md](AGENTS.md) for agent workflows.
3. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community standards; [SECURITY.md](SECURITY.md) for vulnerability reports.
4. [docs/OPEN_SOURCE.en.md](docs/OPEN_SOURCE.en.md) for release readiness checklist.

## Reporting Issues

Use the GitHub issue templates when possible. Include:

- **Environment**: OS, Node version (`node -v`, must be ≥ 22.13), install path (`./install.sh` vs manual).
- **Reproduction**: shortest path from a clean state to the failure.
- **Expected vs actual**: logs, screenshots, or AOL snippets—never API keys, internal hostnames, or customer data.
- **Regression hints**: commit or version if known.

## Pull Requests

1. **Fork** the repo and work on a feature branch (`feat/...`, `fix/...`, `docs/...`).
2. Run the full test suite (same as CI):

   ```bash
   npm ci
   npm run test
   ```

3. **Commit messages**: concise; explain *why*. Prefix style is fine (`fix: ...`, `docs: ...`).
4. **PR description**: motivation, scope, verification steps; link issues (`Fixes #123`).
5. Keep [README.md](README.md) and [README.en.md](README.en.md) in sync when editing either.
6. Do not commit secrets, real `.env` values, or internal-only URLs.

Maintainers review on GitHub; CI must be green before merge.

## Code and Tests

| Area | Convention |
| --- | --- |
| TypeScript / React | Match existing style; Vitest for web/API |
| Install scripts | Consider `scripts/install.test.mjs` and related tests |
| Skills (`skills/`) | Align with `scripts/hosts.mjs` |
| Dependencies | Use `package-lock.json`; new deps must be Apache-2.0–compatible |

Run `npm run test` locally before opening a PR; [GitHub Actions](.github/workflows/ci.yml) runs the same command on `main` and pull requests.

## License

Contributions are licensed under [Apache License 2.0](LICENSE). By submitting a PR you confirm you have the rights to license your changes.

Redistributions must retain [NOTICE](NOTICE) and attribute OntoRaison with a link to the official repository.