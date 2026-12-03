# Release checklist (maintainers)

中英变更日志：[CHANGELOG.md](../CHANGELOG.md) · [CHANGELOG.zh-CN.md](../CHANGELOG.zh-CN.md)

## Version policy

- **Repo release version** = root `package.json` `version` (currently aligned with git tags `vX.Y.Z`).
- **Workspace packages** (`apps/*`, `tools/*`, `packages/*`) keep their own semver; they are not mass-bumped on each repo release unless you explicitly decide otherwise.
- **Historical `v0.1.0`–`v0.3.0`**: documented under `docs/releases/` only; do not retroactively tag them on the public history.

## Before merging a release PR

1. Move `[Unreleased]` entries into a new `## [X.Y.Z] - YYYY-MM-DD` section in **both** changelogs.
2. Add or refresh `docs/releases/vX.Y.Z.md` and `docs/releases/vX.Y.Z.zh-CN.md` (highlights + upgrade notes, not a full copy-paste of CHANGELOG).
3. Bump root `package.json` `version` if needed.
4. Run `npm ci && npm run test` (same as CI).

## After merge to `main`

1. Enable **Discussions** in GitHub repo settings if feature issues link there.
2. Create and push an annotated tag on the merge commit:

   ```bash
   git tag -a v0.4.0 -m "v0.4.0"
   git push origin v0.4.0
   ```

3. [`.github/workflows/release.yml`](../.github/workflows/release.yml) runs tests then creates a GitHub Release whose body combines the English and Chinese release notes (body starts at line 5 of each file).
4. `sync-to-gitee.yml` mirrors tags to Gitee when configured.

## Issue templates

- Bug template **Area / 影响范围** is stored in the issue body only (no automatic `area:*` labels unless you add a labeler workflow later).
- Default GitHub labels remain `bug`, `enhancement`, `documentation`, `question`, etc.