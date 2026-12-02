# ADR 0008: Bring Your Own Backend

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering Team
- **Supersedes:** [ADR 0003](./0003-package-boundaries.md) (package boundaries)
- **Superseded by:** None

## Context

CogniKit set out to be a broad AI frontend platform: five flagship packages (`core`, `react`, `agents`, `devtools`, `create-cognikit`) and a roadmap of about 100 items, including agent loops, voice, artifacts, OpenTelemetry and a hosted playground. `@cognikit/core` also decoded the streaming formats of OpenAI, Anthropic and Gemini.

By late 2026 only `@cognikit/core` had code. Reviewing it showed two problems:

- **Decoding provider formats doesn't scale.** Every provider change becomes a CogniKit bug, and bugs in these adapters (lost Gemini text, invalid Anthropic tool arguments, overwritten OpenAI finish reasons) went unnoticed because the test fixtures were hand-written.
- **The plan competed head-on with established libraries** (Vercel AI SDK, assistant-ui, CopilotKit) without a clear reason to choose CogniKit, and spread effort across packages nobody could use yet.

## Decision

**CogniKit is the frontend half of AI chat for apps that bring their own backend.**

1. **One protocol.** The frontend and backend talk only through the [CogniKit protocol](../protocol.md): a JSON request, answered with `data: {JSON chunk}` server-sent events (or one JSON body). The spec is the product's contract; changing it is a breaking change.
2. **The backend owns models.** CogniKit never calls a model provider, never decodes provider formats, and never handles API keys. Agents, planning, memory, RAG, routing and caching live in the backend, in whatever language the team uses.
3. **Two sides of value.** The frontend side gets state and hooks (`@cognikit/core`, with `useChat` at `@cognikit/core/react`). The backend side gets a spec, a conformance checker and tiny helpers so any backend can be correct quickly.
4. **Packages exist only with code.** A new package is created when real code needs it, not ahead of time. `@cognikit/agents` is dropped; `devtools` and a starter CLI are "later, if users ask".

   > **2026-12-02 amendment:** framework bindings ship as **subpaths of `@cognikit/core`**, not separate packages: `useChat` is `@cognikit/core/react`. Users install one package; React is an optional peer dependency loaded only by that subpath, so the main entry stays framework-free (enforced by a lint rule and a test). The `@cognikit/react` placeholder was removed before it was ever published. Future bindings (Vue, Svelte) would follow the same pattern (`@cognikit/core/vue`).

The phases that follow from this are in [ROADMAP.md](../../ROADMAP.md).

## Consequences

**Positive**

- A short, clear pitch: works with any backend — Python, Go, Node — with no server SDK required.
- Far less to maintain: one decoder with strict validation instead of four provider adapters.
- Off-spec backends fail loudly (`INVALID_CHUNK` naming the missing field) instead of silently.
- Effort goes to what makes the library usable: `useChat`, the tool-call round trip, the backend kit.

**Negative**

- Backends that relayed a provider's raw stream must now convert it to CogniKit chunks. `@cognikit/core` 0.1.x users hit this as a breaking change (see the changeset).
- Apps that want to call a provider straight from the frontend (prototypes, demos) are not served. That is intentional: it requires exposing keys.

## Alternatives considered

- **Keep decoding provider formats alongside the protocol.** Rejected: the maintenance cost stays, and it blurs the contract — backends wouldn't know which format to send.
- **Keep the five-package plan and build it in order.** Rejected: years of work before a differentiated, usable release, competing on ground others already cover.
