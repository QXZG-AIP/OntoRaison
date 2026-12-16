# Open Source Readiness Checklist

Checklist for publishing and operating OntoRaison at [GitHub QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison). Chinese version: [OPEN_SOURCE.md](OPEN_SOURCE.md).

> Open sourcing is more than uploading code—it covers legal compliance, engineering quality, documentation, and community.

## 1. Legal and Compliance

| Item | Requirement | This repo |
| --- | --- | --- |
| License | Align with business strategy; Apache-2.0 is enterprise-friendly | ✅ [LICENSE](../LICENSE) |
| Rights | Confirm you may open-source all included code | ⚠️ Final sign-off by legal |
| Dependency licenses | Compatible with Apache-2.0 | See [DEPENDENCY_LICENSES.md](DEPENDENCY_LICENSES.md) |
| Secrets | No keys, passwords, internal hosts, customer data | Scan before release (gitleaks) |
| Attribution | Redistributions keep NOTICE | ✅ [NOTICE](../NOTICE) |

## 2. Code Quality and Engineering

| Item | This repo |
| --- | --- |
| Tests | `npm run test` |
| CI | GitHub Actions (`.github/workflows/ci.yml`: `test` + `secret-scan`) |
| Locked deps | `package-lock.json` |
| Install/run | `./install.sh`, `./start.sh` — [DEVELOPMENT.md](DEVELOPMENT.md) |

## 3. Documentation

README (EN/ZH), CONTRIBUTING, CODE_OF_CONDUCT, CHANGELOG, SECURITY, architecture docs — all present at repo root or under `docs/`.

## 4. Community Infrastructure

Issue/PR templates under `.github/`; configure GitHub labels and Discussions as needed.

## 5. Pre-Release Checklist

- [ ] Clean-machine install per README works
- [ ] LICENSE present and correct
- [ ] No secret leaks
- [ ] Dependency license audit clean
- [ ] Public history contains no internal commits (use the orphan flow below)
- [ ] Repository contains no internal CI-only files or downstream trigger scripts
- [ ] No internal tags pushed; Release Notes built from [releases/](releases/)
- [ ] GitHub Actions `test` and `secret-scan` both pass
- [ ] Public repo with About + Topics
- [ ] Canonical URL: **https://github.com/QXZG-AIP/OntoRaison**
- [ ] Security Advisories / Discussions / labels enabled as needed

## 6. Publishing to GitHub (no public history)

The internal development history is not published; the public repository receives one clean initial commit:

```bash
# Confirm the working tree is clean, then remove or confirm the internal-only files
git checkout --orphan public-release
git add -A
git commit -m "Initial public release"
git push --force https://github.com/QXZG-AIP/OntoRaison.git public-release:main
```

- Do not push the existing `v0.1.0`/`v0.2.0`/`v0.3.0` tags; recreate Releases from [releases/](releases/).
- When syncing from the internal repository, compare with `git diff --stat` first so internal CI/downstream scripts do not land in the public tree.
- After publishing, check both Actions jobs and the Release assets, then enable Discussions / Security Advisories.

## 7. After Release

Respond to issues/PRs, maintain roadmap visibility, use Topics, share in relevant communities.

Roadmap and feature design: [ROADMAP.md](ROADMAP.md) / [ROADMAP.en.md](ROADMAP.en.md), [feature-design-2026-12.md](feature-design-2026-12.md) / [feature-design-2026-12.en.md](feature-design-2026-12.en.md).