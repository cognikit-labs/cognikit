# ADR 0004: Release Strategy with Changesets and Independent Versioning

- **Status:** Accepted (amended 2026-07-23 — see note below)
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

> **2026-07-23 amendment:** the original version of this ADR described a CI-automated publish pipeline (Changeset Bot, an auto-generated "Version Packages" PR, and a `changesets/action`-driven npm publish on merge). That automation was never made functional — `.github/workflows/release.yml` shipped fully commented out — and the project has decided not to pursue it for now. This revision replaces the automated workflow with the manual process actually in use, while keeping the Changesets tooling, independent versioning, and changelog format, none of which depend on CI automation.

---

## Context

CogniKit is a multi-package monorepo where each package follows independent versioning (ADR 0003, ADR 0005). We need a release strategy that:

1. **Supports independent versioning.** Each package's version is bumped based only on the changes that affect it. A patch to `@cognikit/devtools` must not bump `@cognikit/core`.
2. **Produces human-readable changelogs.** Consumers and contributors must be able to understand what changed in each release without digging through commits.
3. **Keeps the release step simple and auditable.** Version bumping and changelog generation should be mechanical, not hand-crafted per release — even though the actual `npm publish` is triggered manually by a maintainer, not by CI.
4. **Supports pre-releases.** We must be able to publish alpha, beta, and release-candidate versions for early testing without polluting the stable channel.
5. **Scales with contributors.** The process must work whether there is 1 contributor or 50, without the release manager becoming a bottleneck on version bumping or changelog writing (bottlenecking on *when* to publish is acceptable — that's a deliberate maintainer decision, not busywork).

## Decision

**We will use Changesets with independent versioning**, released manually by a maintainer.

The workflow is:

1. Every PR that includes a user-facing change (feature, fix, breaking change) must include a **changeset file** (`.changeset/[random-name].md`) describing the change and its semver impact (`patch`, `minor`, or `major`).
2. Periodically, a maintainer runs `pnpm changeset version` locally. This consumes all pending changesets, bumps the affected package versions, updates each package's `CHANGELOG.md`, and updates internal workspace dependency ranges. The maintainer reviews the resulting diff and commits it directly (or via a small PR, at their discretion).
3. The maintainer then runs `pnpm release` (`turbo run build --filter='./packages/*' && changeset publish`) locally, authenticated to npm with their own credentials, to publish the updated packages and create GitHub Releases from the changelog content.

There is deliberately no CI job that runs `changeset version` or `changeset publish` automatically — releases happen when a maintainer decides to cut one, not on every merge to `main`.

### Changeset File Format

```markdown
---
"@cognikit/react": patch
"@cognikit/agents": minor
---

### Added

- `useChat` hook now supports `onToolCall` callback for tool invocations.

### Fixed

- `@cognikit/agents`' tool registry no longer re-validates a tool's Zod schema on every invocation when the schema hasn't changed.
```

The YAML frontmatter declares which packages are affected and at what semver level. The markdown body is the human-readable changelog entry and will be rendered directly in `CHANGELOG.md`.

## Rationale

### Independent Versioning Built In

Changesets is designed from the ground up for monorepos with independent versioning. When a changeset touches `@cognikit/react` with `patch` and `@cognikit/agents` with `minor`, running `pnpm changeset version` will bump `@cognikit/react` from `0.3.1` to `0.3.2` and `@cognikit/agents` from `0.2.0` to `0.3.0`. Packages not mentioned in the changeset are left untouched.

### Human-Readable Changelogs

Changesets generates `CHANGELOG.md` files in each package directory, formatted with the changeset content organized by semver impact (major, minor, patch). These changelogs are the source of truth for consumers and are embedded in GitHub Releases when the maintainer publishes. Unlike auto-generated changelogs from commit messages, Changeset changelogs are written by humans for humans — they explain *why* a change was made, not just *what* changed.

### CI Verifies, a Maintainer Publishes

CI's role is limited to verification, not publishing: a `changeset-check` job flags pull requests that change packages without including a changeset, so the discipline is enforced without a human gatekeeper reviewing every PR for this specifically. Version bumping (`pnpm changeset version`) and publishing (`pnpm release`) are run locally by a maintainer, deliberately — this keeps npm publish credentials out of CI secrets and lets a human decide *when* a release is warranted rather than shipping on every merge to `main`.

### Pre-Release Mode

Changesets supports a pre-release mode (`pnpm changeset pre enter beta`) where all version bumps are tagged as pre-releases (e.g., `0.3.2-beta.0`, `0.3.2-beta.1`). This allows us to publish beta versions for community testing without affecting the `latest` npm dist-tag. When the pre-release cycle is complete, `pnpm changeset pre exit` merges the pre-release changelog entries and resumes normal versioning. This works identically whether the eventual publish is CI-driven or maintainer-driven.

This is essential for CogniKit, where breaking changes in `0.x` minors (ADR 0005) may benefit from community testing before being promoted to the stable channel.

### GitHub Releases

The `changeset publish` command, combined with the `@changesets/changelog-github` package, creates GitHub Releases for each published package with the changelog content when a maintainer runs it. This gives consumers a browsable history of changes on GitHub and enables release notifications for watchers.

## Consequences

### Positive

- **Consistent version bumps and changelogs.** Every release follows the same mechanical process for version bumping and changelog generation — no hand-crafted version numbers, no forgotten changelogs, no out-of-sync package versions.
- **Consumer-friendly changelogs.** Every package's `CHANGELOG.md` is written by the developer who made the change, at the time of the change, with full context.
- **Pre-release support.** Alpha and beta releases are a first-class workflow, not an afterthought.
- **No CI secrets for npm publish.** Because publishing is a local, maintainer-run step, there's no `NPM_TOKEN` sitting in GitHub Actions secrets and no CI-compromise attack surface for npm publish access.
- **Lightweight enforcement.** The `changeset-check` CI job flags missing changesets on PRs without requiring a full auto-PR pipeline.

### Negative

- **Release cadence depends on a maintainer's availability.** Since nothing auto-publishes on merge, releases only happen when someone runs `pnpm changeset version` / `pnpm release`. We mitigate this by keeping the commands to a single line each and documenting the cadence expectation in `CONTRIBUTING.md`.
- **Changeset discipline is required.** Every contributor must learn to add a changeset. For trivial changes (typos, internal refactors, test-only changes), this can feel like overhead. We mitigate this by documenting the workflow clearly (see `CONTRIBUTING.md`) and via the `changeset-check` CI job. Changesets can also be added by the PR reviewer if the author forgets.
- **Tooling dependency.** We depend on the Changesets project for versioning and changelog generation. If Changesets were to become unmaintained, we would need to migrate to an alternative. The risk is low given Changesets' widespread adoption in the ecosystem (used by Next.js, Prisma, Chakra UI, and many others).

## Alternatives Considered

### Fixed/Locked Versioning

**Pros:** All packages share the same version number. Changelogs are unified. No need to track which package changed at which level. Consumers always use compatible versions because everything is published together.

**Cons:** A breaking change in `@cognikit/devtools` forces a major version bump on `@cognikit/core`, even though core hasn't changed. This creates unnecessary churn for consumers who only use a subset of packages. Over time, the major version number becomes meaningless because it reflects the most volatile package, not the stability of the library as a whole. This contradicts our architectural goal of independent package maturity (ADR 0005).

**Why rejected:** Fixed versioning couples packages that are designed to be independent. It undermines the value proposition of the multi-package architecture.

### Manual Versioning

**Pros:** Maximum control. No tooling dependency. Release manager can craft the perfect changelog and version bump strategy.

**Cons:** Error-prone. Easy to forget to bump a dependent package, update an internal workspace dependency, or write a changelog entry. Becomes unsustainable with more than a handful of packages or contributors. The release manager becomes a bottleneck — no releases happen without their manual intervention.

**Why rejected:** Manual versioning does not scale and introduces human error into a process where mistakes have public consequences (incorrect npm versions, broken consumers).

### semantic-release with Conventional Commits

**Pros:** Fully automated. Version bumps are derived from commit message conventions (`fix:` → patch, `feat:` → minor, `BREAKING CHANGE:` → major). No changeset files to maintain. Works well for single-package repositories.

**Cons:** Commits are not changelogs. A commit message like `fix: update stream handling` becomes a changelog entry, which is rarely consumer-friendly. Enforcing Conventional Commits at the commit level is stricter than enforcing changesets at the PR level — contributors must amend commits, not just add a file. The monorepo support in `semantic-release` relies on plugins (`@semantic-release/monorepo`, `@semantic-release/git`) that are community-maintained and less battle-tested than Changesets. Independent versioning is possible but more complex to configure.

**Why rejected:** Changesets provides better changelogs and a more contributor-friendly workflow. The changeset is a PR-level artifact, not a commit-level artifact, which is a better fit for our review process.

---

## References

- [Changesets Documentation](https://github.com/changesets/changesets)
- [Changesets GitHub Action](https://github.com/changesets/action)
- [Changesets Changelog GitHub](https://github.com/changesets/changelog-github)
- [semantic-release](https://semantic-release.gitbook.io)
