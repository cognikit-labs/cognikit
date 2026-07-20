# Changelog

CogniKit uses [Changesets](https://github.com/changesets/changesets) to manage versioning and changelogs. Each package has its own auto-generated changelog based on the changeset files in `.changeset/`.

---

## Per-Package Changelogs

- [**@cognikit/core**](./packages/core/CHANGELOG.md)
- [**@cognikit/react**](./packages/react/CHANGELOG.md)

Additional package changelogs will be linked here as packages are added to the monorepo.

---

## Using Changesets

To generate changelogs locally:

```bash
# Create a new changeset for your changes
pnpm changeset

# Consume changesets and update package versions + changelogs (maintainers only)
pnpm changeset version

# See what would be included in the next release
pnpm changeset status
```

---

## Release Notes

Detailed release notes for each version are published on the [GitHub Releases page](https://github.com/cognikit-labs/cognikit/releases). Each release includes:

- A summary of changes across all packages
- Migration guides for breaking changes
- Links to updated documentation

---

## Versioning

CogniKit follows [Semantic Versioning](https://semver.org/):

- **Patch** (`0.1.x`): Bug fixes and internal improvements
- **Minor** (`0.x.0`): New features, non-breaking API additions
- **Major** (`x.0.0`): Breaking changes, removed APIs

During the `0.x` development phase, minor versions may include breaking changes following the [Cargo-style pre-1.0 convention](https://doc.rust-lang.org/cargo/reference/semver.html).

---

## Stay Updated

- Watch the [GitHub repository](https://github.com/cognikit-labs/cognikit) for release notifications
- Join our [Discord](https://discord.gg/cognikit) for release announcements
- Follow [@cognikit](https://twitter.com/cognikit) on Twitter/X
