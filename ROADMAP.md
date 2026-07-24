# Roadmap

This document outlines the planned development phases for CogniKit. It is a living document - priorities may shift based on community feedback, ecosystem changes, and real-world usage patterns.

CogniKit is organized around **five flagship packages**, each corresponding to one phase below: `@cognikit/core`, `@cognikit/react`, `@cognikit/agents`, `@cognikit/devtools`, and `create-cognikit`. Earlier drafts of this roadmap split the same surface area across many more standalone packages (`chat`, `streaming`, `tools`, `artifacts`, `voice`, `markdown`, `citations`, `analytics`, `observability`). That split added packaging overhead without a corresponding benefit - most of those concerns are either UI (and belong with everything else UI-related in `@cognikit/react`) or agent capabilities (and belong with everything else agentic in `@cognikit/agents`). This revision folds each of them into the flagship package that owns their responsibility; see [ADR 0003](./docs/adr/0003-package-boundaries.md) for the full rationale.

---

## Phase 1: Core Runtime ✅ Complete

**Goal**: Establish the monorepo infrastructure and build the framework-agnostic runtime that every other package depends on. This is the foundation of CogniKit.

**Deliverable**: `@cognikit/core`

### Infrastructure

| # | Item | Status |
| - | ---- | ------ |
| 1 | Initialize pnpm workspace monorepo | ✅ |
| 2 | Configure Turborepo build pipeline | ✅ |
| 3 | Set up TypeScript `tsconfig.base.json` | ✅ |
| 4 | Configure Biome for linting and formatting | ✅ |
| 5 | Set up Vitest workspace config | ✅ |
| 6 | Configure Husky pre-commit hooks | ✅ |
| 7 | Set up commitlint (Conventional Commits) | ✅ |
| 8 | Configure Changesets for versioning | ✅ |
| 9 | Set up GitHub Actions CI (lint, typecheck, test, build) | ✅ |
| 10 | Add `.editorconfig`, `.npmrc`, `.gitignore` | ✅ |

### Runtime

| # | Item | Status |
| - | ---- | ------ |
| 1 | Define core types: `Message`, `ToolCall`, `ToolResult`, `StreamChunk`, `ChatOptions` | ✅ |
| 2 | Implement SSE streaming parser with incremental parsing | ✅ |
| 3 | Implement streaming pipeline: request → parse → buffer → emit | ✅ |
| 4 | Add `AbortController` integration - pre-fetch + mid-stream cancellation via signal threading | ✅ |
| 5 | Implement automatic retry with exponential backoff + full jitter | ✅ |
| 6 | Build middleware/plugin system for request/response interception | ✅ |
| 7 | Implement header management and auth token handling | ✅ |
| 8 | Add request deduplication for concurrent identical calls | ✅ |
| 9 | Build XState v5 state machines for chat and streaming lifecycle | ✅ |
| 10 | Write comprehensive unit tests (250 tests, 20 files) | ✅ |
| 11 | Split API surface: `runChat()` push (callbacks + abort + auto-assembly) + `streamChat()` pull (async iterable) | ✅ |
| 12 | Package publishing setup (npm, provenance, automated releases) | ✅ |
| 13 | Publish `@cognikit/core@0.1.3` to npm | ✅ |
| 14 | Push test coverage to 90%+ | 📋 |

**Deliverables**: Working monorepo with automated CI and quality tooling, plus `@cognikit/core` with types, streaming pipeline, middleware, and plugin system.

---

## Phase 2: React 📋 TODO

**Goal**: Deliver the primary way most developers will use CogniKit - hooks and components covering chat, tool-call rendering, generative artifacts, and voice, all in a single package.

**Dependencies**: Phase 1

**Deliverable**: `@cognikit/react`

### Chat

| # | Item | Status |
| - | ---- | ------ |
| 1 | Implement `useChat` hook (messages, input, streaming, error handling) | 📋 |
| 2 | Implement `useThread` hook (persistence, branching, thread management) | 📋 |
| 3 | Build `ChatMessages` component (message list with streaming) | 📋 |
| 4 | Build `ChatMessage` component (single message with role badges) | 📋 |
| 5 | Build `ChatInput` component (textarea, submit, file attachments) | 📋 |
| 6 | Implement `ChatProvider` context and `useChatContext` | 📋 |
| 7 | Add message persistence (localStorage, IndexedDB) | 📋 |
| 8 | Implement scroll management (auto-scroll, scroll-to-bottom button) | 📋 |
| 9 | Add accessibility: ARIA live regions, keyboard navigation, focus management | 📋 |

### Content Rendering

| # | Item | Status |
| - | ---- | ------ |
| 10 | Add markdown rendering for message content | 📋 |
| 11 | Add citations/source rendering for message content | 📋 |

### Tool Call Rendering

| # | Item | Status |
| - | ---- | ------ |
| 12 | Build `useToolCall` hook (invoke, status, result, render) | 📋 |
| 13 | Build `ToolCallRenderer` component | 📋 |
| 14 | Streaming tool call updates in chat messages | 📋 |

Tool call *rendering* lives here; the tool registry, execution, and validation that power it are an agent capability - see Phase 3.

### Artifacts

| # | Item | Status |
| - | ---- | ------ |
| 15 | Define artifact content types (code, image, chart, table, svg, mermaid) | 📋 |
| 16 | Implement `useArtifact` hook (parse, stream, render, download) | 📋 |
| 17 | Build `ArtifactCard` component (preview card with content type badge) | 📋 |
| 18 | Build `ArtifactViewer` component (full-screen viewer with toolbar) | 📋 |
| 19 | Add syntax highlighting integration (Shiki) | 📋 |
| 20 | Implement Mermaid diagram rendering | 📋 |
| 21 | Add download/export functionality per content type | 📋 |
| 22 | Implement artifact versioning (iterate with model) | 📋 |

### Voice

| # | Item | Status |
| - | ---- | ------ |
| 23 | Implement `useVoice` hook wrapping speech-to-text (STT) with Web Speech API and cloud fallbacks | 📋 |
| 24 | Implement text-to-speech (TTS) with streaming audio output | 📋 |
| 25 | Build `VoiceRecorder` component (record, pause, stop, visualizer) | 📋 |
| 26 | Add Voice Activity Detection (VAD) for automatic speech detection | 📋 |
| 27 | Implement audio visualization (waveform, levels) | 📋 |
| 28 | Add push-to-talk mode alongside VAD mode | 📋 |
| 29 | Integrate voice with `useChat` (voice input → text → model → voice output) | 📋 |
| 30 | Accessibility: captions, transcripts, volume control | 📋 |

### Wrap-up

| # | Item | Status |
| - | ---- | ------ |
| 31 | Write unit and integration tests | 📋 |
| 32 | Create example apps (basic chat, tool calling, artifacts, voice) | 📋 |
| 33 | Publish `@cognikit/react@0.1.0` | 📋 |

**Deliverables**: `@cognikit/react` - hooks and components for chat, tool-call rendering, artifacts, and voice, with persistence and accessibility built in.

---

## Phase 3: Agents 📋 TODO

**Goal**: Own everything agentic - from type-safe tool calling up through autonomous multi-step workflows. Tool calling is an agent capability, not an independent package: registering and executing a tool is the smallest unit of agent behavior, and it shares infrastructure (validation, lifecycle tracking, tracing) with the larger planning/memory/workflow surface.

**Dependencies**: Phase 1

**Deliverable**: `@cognikit/agents`

### Tool Calling

| # | Item | Status |
| - | ---- | ------ |
| 1 | Define `ToolDefinition` and `ToolCall` core types | 📋 |
| 2 | Implement Zod schema integration for tool parameter validation | 📋 |
| 3 | Implement tool registry (register, resolve, invoke) | 📋 |
| 4 | Implement client-side tool execution | 📋 |
| 5 | Add tool call lifecycle states (pending, executing, success, error) | 📋 |
| 6 | Add tool call confirmation flow (human approval before execution) | 📋 |

`@cognikit/react`'s `useToolCall` hook and `ToolCallRenderer` component (Phase 2) are the UI layer on top of this registry and execution engine.

### Planning & Memory

| # | Item | Status |
| - | ---- | ------ |
| 7 | Design agent loop architecture (observe → plan → act → reflect) | 📋 |
| 8 | Implement agent planning (break goal into steps) | 📋 |
| 9 | Build agent memory system (short-term context + long-term storage) | 📋 |

### Workflows & Oversight

| # | Item | Status |
| - | ---- | ------ |
| 10 | Implement multi-step execution with agent configuration (model, tools, system prompt, max steps) | 📋 |
| 11 | Implement agent interruption and human-in-the-loop approval | 📋 |
| 12 | Add agent execution tracing | 📋 |

### Wrap-up

| # | Item | Status |
| - | ---- | ------ |
| 13 | Write tests for tool call flows, agent loop, and memory | 📋 |
| 14 | Create example: research agent | 📋 |
| 15 | Publish `@cognikit/agents@0.1.0` | 📋 |

**Deliverables**: `@cognikit/agents` - type-safe tool calling with Zod validation and client-side execution, plus planning, memory, workflows, tracing, and human approval for autonomous multi-step agents.

---

## Phase 4: DevTools 📋 TODO

**Goal**: Give developers visibility into what CogniKit is doing at runtime - streaming, tool calls, state transitions, token spend - in one developer tooling package. Observability (metrics, tracing infrastructure) lives here for now rather than as its own package; see [ADR 0003](./docs/adr/0003-package-boundaries.md) for when that might change.

**Dependencies**: Phase 1, Phase 2, Phase 3

**Deliverable**: `@cognikit/devtools`

| # | Item | Status |
| - | ---- | ------ |
| 1 | Build DevTools inspector panel component | 📋 |
| 2 | Implement streaming debugger (view raw SSE frames, latency, chunks) | 📋 |
| 3 | Build tool call trace viewer (timeline of all tool invocations) | 📋 |
| 4 | Implement message inspector (view raw message payloads) | 📋 |
| 5 | Add token usage dashboard (input/output tokens, cost estimates) | 📋 |
| 6 | Build request timeline / network waterfall view (request timing, retries, errors) | 📋 |
| 7 | Implement state machine visualizer (live state chart) | 📋 |
| 8 | Add OpenTelemetry integration (traces and spans) for production observability | 📋 |
| 9 | Build latency histograms (TTFB, time-to-completion, inter-chunk delay) | 📋 |
| 10 | Implement error rate tracking by error code | 📋 |
| 11 | Document observability setup (OTEL collector, export to Datadog/Grafana/etc.) | 📋 |
| 12 | Add DevTools toggle and overlay system | 📋 |
| 13 | Write tests for DevTools components | 📋 |
| 14 | Publish `@cognikit/devtools@0.1.0` | 📋 |

**Deliverables**: In-app DevTools panel for debugging AI integrations, plus OpenTelemetry-based observability for production monitoring.

---

## Phase 5: Developer Experience 📋 TODO

**Goal**: Make it effortless to start a new CogniKit project and to explore what the toolkit can do, via a public playground, complete documentation, and a project scaffolding CLI.

**Dependencies**: Phases 1-4

**Deliverable**: `create-cognikit`

### Playground & Documentation

| # | Item | Status |
| - | ---- | ------ |
| 1 | Implement chat demo (streaming, tool calling, artifacts) | 📋 |
| 2 | Implement voice demo (STT, TTS, VAD) | 📋 |
| 3 | Implement agent demo (multi-step workflows) | 📋 |
| 4 | Integrate DevTools panel into playground | 📋 |
| 5 | Add theme switcher (light, dark, system) | 📋 |
| 6 | Add API key configuration UI | 📋 |
| 7 | Implement shareable demo links | 📋 |
| 8 | Deploy to playground.cognikit.dev | 📋 |
| 9 | Add E2E tests for playground | 📋 |
| 10 | Complete API reference and guide documentation | 📋 |

### CLI & Templates

| # | Item | Status |
| - | ---- | ------ |
| 11 | Build `create-cognikit` CLI (project scaffolding) | 📋 |
| 12 | Template: Chat (Next.js + `@cognikit/react` chat) | 📋 |
| 13 | Template: Voice Assistant (voice I/O) | 📋 |
| 14 | Template: Tool Calling (chat + tool calling) | 📋 |
| 15 | Template: Research Agent (agent loop + tool calling) | 📋 |
| 16 | Template: Minimal (Node.js + `@cognikit/core` only, no UI framework) | 📋 |
| 17 | Add template tests and CI verification | 📋 |
| 18 | Write template documentation and READMEs | 📋 |
| 19 | Publish `create-cognikit@1.0.0-beta` | 📋 |
| 20 | Release `@cognikit/*@1.0.0-beta` | 📋 |

**Deliverables**: Public playground at playground.cognikit.dev, complete documentation, and `create-cognikit` CLI with 5 starter templates, culminating in the `v1.0.0-beta` release.

---

## Future (Post-1.0)

These items are on our radar but not yet scheduled into a specific phase:

- **Vue adapter** (`@cognikit/vue`) - Vue 3 composables and components
- **Svelte adapter** (`@cognikit/svelte`) - Svelte stores and components
- **Solid adapter** (`@cognikit/solid`) - SolidJS signals and components
- **Standalone observability package** (`@cognikit/observability`) - split out of `@cognikit/devtools` if production observability needs outgrow developer tooling
- **Multi-model routing** - Intelligent model selection based on cost, latency, capability
- **Caching layer** - Built-in response caching with TTL and invalidation strategies
- **RAG utilities** - Retrieval-augmented generation helpers
- **Prompt management** - Version-controlled prompt templates with A/B testing
- **React Native support** - Mobile-optimized components and native voice integration
- **Edge runtime optimization** - First-class support for Cloudflare Workers, Deno Deploy, Vercel Edge

---

**Status Legend**:
- ✅ Complete
- 🔄 In Progress
- 📋 TODO
- 💡 Proposed

**Last Updated**: July 2026
