# ADR 0004: Release Strategy with Changesets and Independent Versioning

- **Status:** Accepted
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit is a multi-package monorepo where each package follows independent versioning (ADR 0003, ADR 0005). We need a release strategy that:

1. **Supports independent versioning.** Each package's version is bumped based only on the changes that affect it. A patch to `@cognikit/devtools` must not bump `@cognikit/core`.
2. **Produces human-readable changelogs.** Consumers and contributors must be able to understand what changed in each release without digging through commits.
3. **Integrates with CI.** The release process must be automatable: no manual version bumping, no manual changelog generation, no manual `npm publish`.
4. **Supports pre-releases.** We must be able to publish alpha, beta, and release-candidate versions for early testing without polluting the stable channel.
5. **Scales with contributors.** The process must work whether there is 1 contributor or 50, without the release manager becoming a bottleneck.

## Decision

**We will use Changesets with independent versioning** as our release mechanism.

The workflow is:

1. Every PR that includes a user-facing change (feature, fix, breaking change) must include a **changeset file** (`.changeset/[random-name].md`) describing the change and its semver impact (`patch`, `minor`, or `major`).
2. When the PR is merged to `main`, CI opens (or updates) a **"Version Packages" PR** that accumulates all pending changesets, bumps the affected package versions, updates changelogs, and updates internal workspace dependencies.
3. Merging the "Version Packages" PR triggers the **publish workflow**, which runs `pnpm changeset publish`, pushing the updated packages to the npm registry and creating GitHub Releases with the changelog content.

### Changeset File Format

```markdown
---
"@cognikit/react": patch
"@cognikit/chat": minor
---

### Added

- `useChat` hook now supports `onToolCall` callback for tool invocations.

### Fixed

- `useCompletion` no longer re-renders on every keystroke when `streamProtocol` is `text`.
```

The YAML frontmatter declares which packages are affected and at what semver level. The markdown body is the human-readable changelog entry and will be rendered directly in `CHANGELOG.md`.

## Rationale

### Independent Versioning Built In

Changesets is designed from the ground up for monorepos with independent versioning. When a changeset touches `@cognikit/react` with `patch` and `@cognikit/chat` with `minor`, the "Version Packages" PR will bump `@cognikit/react` from `0.3.1` to `0.3.2` and `@cognikit/chat` from `0.2.0` to `0.3.0`. Packages not mentioned in the changeset are left untouched.

### Human-Readable Changelogs

Changesets generates `CHANGELOG.md` files in each package directory, formatted with the changeset content organized by semver impact (major, minor, patch). These changelogs are the source of truth for consumers and are automatically embedded in GitHub Releases. Unlike auto-generated changelogs from commit messages, Changeset changelogs are written by humans for humans — they explain *why* a change was made, not just *what* changed.

### CI-Native

The entire workflow is designed to run in CI:

- **Changeset Bot** (via GitHub Actions) detects PRs without changesets and comments with a reminder. This enforces the changeset discipline without a human gatekeeper.
- **Version Packages PR** is created and updated automatically by CI. The release manager's only job is to review and merge it — no local tooling required.
- **Publish** is triggered on merge of the Version Packages PR. It authenticates to npm via a CI secret (`NPM_TOKEN`) and publishes each changed package.

### Pre-Release Mode

Changesets supports a pre-release mode (`pnpm changeset pre enter beta`) where all version bumps are tagged as pre-releases (e.g., `0.3.2-beta.0`, `0.3.2-beta.1`). This allows us to publish beta versions for community testing without affecting the `latest` npm dist-tag. When the pre-release cycle is complete, `pnpm changeset pre exit` merges the pre-release changelog entries and resumes normal versioning.

This is essential for CogniKit, where breaking changes in `0.x` minors (ADR 0005) may benefit from community testing before being promoted to the stable channel.

### GitHub Releases

The `changeset publish` command, combined with the `@changesets/changelog-github` package, automatically creates GitHub Releases for each published package with the changelog content. This gives consumers a browsable history of changes on GitHub and enables release notifications for watchers.

## Consequences

### Positive

- **Automated and consistent.** Every release follows the same process. No manual version bumping, no forgotten changelogs, no out-of-sync package versions.
- **Consumer-friendly changelogs.** Every package's `CHANGELOG.md` is written by the developer who made the change, at the time of the change, with full context.
- **Pre-release support.** Alpha and beta releases are a first-class workflow, not an afterthought.
- **CI-driven.** Releases happen in CI, not on a developer's machine. This eliminates "works on my machine" release issues and ensures consistent npm authentication.
- **Enforced discipline.** The Changeset Bot reminds contributors to add changesets, making it harder to forget than to remember.

### Negative

- **Version Packages PRs can accumulate many changes.** In active development periods, the Version Packages PR may contain dozens of changes across multiple packages. The release manager must review the combined changelog for accuracy and coherence, which can be a significant task. We mitigate this by reviewing changesets during the PR review process (the changeset is part of the diff) and merging the Version Packages PR frequently.
- **Changeset discipline is required.** Every contributor must learn to add a changeset. For trivial changes (typos, internal refactors, test-only changes), this can feel like overhead. We mitigate this by documenting the workflow clearly (see `CONTRIBUTING.md`) and using the Changeset Bot to provide gentle reminders. Changesets can also be added by the PR reviewer if the author forgets.
- **Tooling dependency.** We depend on the Changesets project for our release pipeline. If Changesets were to become unmaintained, we would need to migrate to an alternative. The risk is low given Changesets' widespread adoption in the ecosystem (used by Next.js, Prisma, Chakra UI, and many others).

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
