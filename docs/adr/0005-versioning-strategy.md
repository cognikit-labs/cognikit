# ADR 0005: Versioning Strategy — 0.x Semver with Independent Bumps

- **Status:** Accepted
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit is a multi-package library in its early development phase. Each package has its own semantic version (ADR 0003). We must decide:

1. **Pre-1.0 versioning policy.** How do we communicate breaking changes, new features, and fixes while the library is in a pre-stable state (0.x)?
2. **Post-1.0 versioning policy.** Once a package reaches stability, how strict is our semver contract?
3. **Independent versioning rules.** How do version bumps interact across packages? If `@cognikit/core` makes a breaking change, must `@cognikit/react` also bump its major version?
4. **Graduation criteria.** When does a package graduate from 0.x to 1.0?

## Decision

### Pre-1.0: 0.x Semver with Independent Bumps

We adopt the **industry-standard 0.x convention**, where the semantics are:

| Version Component | Pre-1.0 Meaning | Post-1.0 Meaning |
|---|---|---|
| **Major** (X in X.Y.Z) | Always `0` — indicates pre-stable status | Breaking changes |
| **Minor** (Y in 0.Y.Z) | **May contain breaking changes** | New features (backward-compatible) |
| **Patch** (Z in 0.Y.Z) | Bug fixes and non-breaking improvements | Bug fixes (backward-compatible) |

**During the 0.x phase, breaking changes are permitted in minor version bumps.** A consumer upgrading from `0.3.0` to `0.4.0` should read the changelog and expect potential breaking changes. A consumer upgrading from `0.3.0` to `0.3.1` should expect only backward-compatible fixes.

This convention is used by virtually every major JavaScript library during its pre-1.0 phase (React, Vue, Vite, Tailwind CSS, TanStack Query, and many others).

### Post-1.0: Strict Semver

Once a package reaches 1.0, the semver contract becomes strict:

| Version Component | Post-1.0 Meaning |
|---|---|
| **Major** | Breaking changes. Consumers must update their code. |
| **Minor** | New features. Fully backward-compatible. |
| **Patch** | Bug fixes. Fully backward-compatible. |

A post-1.0 package that needs to make a breaking change must bump the major version. There are no exceptions.

### Version Bump Rules (Common Scenarios)

| Scenario | `core` | `runtime` | `chat` | `react` |
|---|---|---|---|---|
| Bug fix in `core` | patch | — | — | — |
| New feature in `core` (non-breaking) | minor | — | — | — |
| Breaking change in `core` | **minor** (0.x) | — | — | — |
| Bug fix in `react` | — | — | — | patch |
| `core` breaking change requires `chat` update | minor | — | minor (to bump dep) | — |
| `chat` breaking change (API change) | — | — | minor (0.x) | minor (to adopt new API) |

### Package Independence

Package versions are **fully independent** with one exception: when a dependency's breaking change forces a consumer to update its code, the consumer should bump its own version at least to the level that reflects the adaptation (typically a minor bump in 0.x).

However, this is a **decision made by the consumer package's maintainer**, not an automatic cascade. A breaking change in `@cognikit/core` does not *force* `@cognikit/react` to bump its version if `@cognikit/react` does not need code changes to accommodate it.

## Rationale

### Industry Convention

The 0.x convention is universally understood. Every JavaScript developer knows that `0.x` means "API may change without a major version bump." Adopting any other convention (e.g., starting at 1.0 immediately, or using 0.x with strict semver) would confuse consumers and contradict ecosystem norms.

### Rapid Iteration Without Major-Version Fatigue

If we applied strict semver to 0.x (i.e., breaking changes always require a major bump), a package would go through `0.1.0`, `1.0.0`, `2.0.0`, `3.0.0` within a few months. The major version number would inflate rapidly and lose its signaling value. The 0.x convention allows us to iterate aggressively during early development without exhausting the major version namespace.

### Independent Maturity

Different packages will reach stability at different times. `@cognikit/core`, being the foundation, may stabilize quickly (fewer surface area changes). `@cognikit/react` may iterate rapidly as we discover the best hook API design. Independent versioning allows each package to graduate to 1.0 on its own timeline.

### Clear 1.0 Contract

When a package reaches 1.0, it signals to consumers that the API is stable and breaking changes will be communicated with a major version bump and migration guides. The 0.x → 1.0 transition is a significant event that communicates confidence and stability.

## Graduation Criteria for 1.0

A package graduates from 0.x to 1.0 when all of the following criteria are met:

1. **API Stability.** The package's public API has received zero breaking changes for at least **60 days**. This demonstrates that the API design is mature and unlikely to change.
2. **Production Validation.** The package has been used in at least **two production applications** (internal or external) for at least 30 days, with no critical bugs discovered that required API changes to fix.
3. **Deprecation-Free Backlog.** There are no known deprecation-worthy API surfaces. If we know a method signature is wrong and will need to change, we must make that change before 1.0, not deprecate it and fix it in 2.0.
4. **Documentation Completeness.** The package's public API is fully documented with TSDoc comments, usage examples, and a package-level README covering all major use cases.
5. **Testing Coverage.** The package has at least 90% line coverage and 100% coverage of the public API surface. Edge cases and error states are tested.

These criteria are intentionally strict. 1.0 is a commitment to consumers that we will not break their code without a major version bump and a migration path.

## Consequences

### Positive

- **Consumer trust.** The 0.x → 1.0 progression is clear and well-understood. Consumers know what to expect at each stage.
- **Rapid iteration in 0.x.** Developers can make breaking changes without the ceremony of a major version bump and migration guide. This is appropriate for early-stage packages where the API is still being discovered.
- **Independent stability signals.** A package at 1.0 communicates genuine stability. A package at 0.x communicates that consumers should pin their versions and expect changes.
- **Enforced stability discipline post-1.0.** The graduation criteria ensure we don't prematurely label a package as stable.

### Negative

- **Consumer vigilance during 0.x.** Consumers upgrading a 0.x package must read the changelog carefully. A minor bump may contain breaking changes. We mitigate this by clearly labeling breaking changes in the changelog with a `### Breaking Changes` section and by communicating major API shifts through our release channels (GitHub Discussions, changelog, social media).
- **Graduation criteria are high.** The 60-day stability window and two-production-consumer requirement mean packages may stay in 0.x for a significant period. We accept this trade-off: it is better to be in 0.x longer than to rush a 1.0 and regret it.
- **Complexity of independent maturity.** Consumers may find it confusing that some packages are at 1.0 while others are at 0.x. We mitigate this with clear documentation and a compatibility table in the root README.

## Alternatives Considered

### Strict Semver from Day One (Start at 1.0)

**Pros:** Consumers get the full semver contract immediately. No pre-1.0 ambiguity. Every breaking change is a major version bump, which is the most communicative signal.

**Cons:** In the early development phase, the API changes frequently. A package would go through major versions rapidly: `1.0.0`, `2.0.0`, `3.0.0`, `4.0.0` in the span of months. This inflates the version number, desensitizes consumers to major bumps (they stop reading changelogs), and makes the project appear unstable. It also violates ecosystem norms.

**Why rejected:** The 0.x convention exists precisely to solve this problem. Starting at 1.0 and making frequent breaking changes is worse than being honest about pre-stable status with 0.x.

### 0.x with Strict Semver (Breaking Changes = 0.x → 1.0)

**Pros:** Semver is always strict. No ambiguity at any version.

**Cons:** This is semantically equivalent to starting at 1.0 — the version number after the first breaking change is `1.0.0` regardless of whether we started at `0.1.0` or `1.0.0`. It defeats the purpose of 0.x and is confusing to consumers who expect the standard 0.x convention.

**Why rejected:** This is not how 0.x is understood in the JavaScript ecosystem. Adopting it would be confusing and non-standard.

### Fixed Versioning Across All Packages

**Pros:** Simplest consumer experience — one version number to track. All packages are guaranteed compatible because they are versioned together.

**Cons:** Contradicts ADR 0003's independent package boundaries. A breaking change in `@cognikit/devtools` forces a version bump on `@cognikit/core`. Package maturity is coupled.

**Why rejected:** Already addressed in ADR 0003 and ADR 0004. Fixed versioning undermines the architectural purpose of separate packages.

---

## References

- [Semantic Versioning Specification (Semver)](https://semver.org)
- [npm Semver Calculator](https://semver.npmjs.com)
- [Changesets: Versioning Philosophy](https://github.com/changesets/changesets/blob/main/docs/decisions.md)
- [Cargo (Rust): 0.x Semver Convention](https://doc.rust-lang.org/cargo/reference/semver.html)
- [Go Modules: Pre-1.0 Versioning](https://go.dev/doc/modules/version-numbers)
