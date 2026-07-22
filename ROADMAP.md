# Roadmap

This document outlines the planned development phases for CogniKit. It is a living document — priorities may shift based on community feedback, ecosystem changes, and real-world usage patterns.

---

## Phase 0: Repository Setup ✅ Complete

**Goal**: Establish the monorepo infrastructure, CI/CD pipeline, and development tooling.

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

**Deliverables**: Working monorepo with automated CI and quality tooling.

---

## Phase 1: Core Runtime ✅ Complete

**Goal**: Build the framework-agnostic runtime that all other packages depend on. This is the foundation of CogniKit.

**Dependencies**: Phase 0

| # | Item | Status |
| - | ---- | ------ |
| 1 | Define core types: `Message`, `ToolCall`, `ToolResult`, `StreamChunk`, `ChatOptions` | ✅ |
| 2 | Implement SSE streaming parser with incremental parsing | ✅ |
| 3 | Implement streaming pipeline: request → parse → buffer → emit | ✅ |
| 4 | Add `AbortController` integration — pre-fetch + mid-stream cancellation via signal threading | ✅ |
| 5 | Implement automatic retry with exponential backoff + full jitter | ✅ |
| 6 | Build middleware/plugin system for request/response interception | ✅ |
| 7 | Implement header management and auth token handling | ✅ |
| 8 | Add request deduplication for concurrent identical calls | ✅ |
| 9 | Build XState v5 state machines for chat and streaming lifecycle | ✅ |
| 10 | Write comprehensive unit tests (99 tests, 9 suites) | ✅ |
| 11 | Split API surface: `runChat()` push (callbacks + abort + auto-assembly) + `streamChat()` pull (async iterable) | ✅ |
| 12 | Package publishing setup (npm, provenance, automated releases) | ✅ |
| 13 | Publish `@cognikit/core@0.1.1` to npm | ✅ |

**Deliverables**: `@cognikit/core` package with types, streaming pipeline, middleware, and plugin system.

---

## Phase 2: Chat 📋 TODO

**Goal**: Deliver the core chat experience — the primary use case for CogniKit.

**Dependencies**: Phase 1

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
| 10 | Write unit and integration tests | 📋 |
| 11 | Create example: basic Next.js chat app | 📋 |
| 12 | Publish `@cognikit/react@0.2.0-alpha` | 📋 |

**Deliverables**: Working chat components and hooks with persistence and a11y.

---

## Phase 3: Tool Calling 📋 TODO

**Goal**: Enable structured tool/function calling with type-safe schemas and client-side rendering.

**Dependencies**: Phase 2

| # | Item | Status |
| - | ---- | ------ |
| 1 | Define `ToolDefinition` and `ToolCall` core types | 📋 |
| 2 | Implement Zod schema integration for tool parameter validation | 📋 |
| 3 | Build `useToolCall` hook (invoke, status, result, render) | 📋 |
| 4 | Implement tool registry (register, resolve, invoke) | 📋 |
| 5 | Build `ToolCallRenderer` component | 📋 |
| 6 | Add tool call lifecycle states (pending, executing, success, error) | 📋 |
| 7 | Implement client-side tool execution | 📋 |
| 8 | Add tool call confirmation flow (user approves before execution) | 📋 |
| 9 | Streaming tool call updates in chat messages | 📋 |
| 10 | Write tests for tool call flows | 📋 |
| 11 | Create example: tool-calling assistant | 📋 |
| 12 | Publish updated packages | 📋 |

**Deliverables**: Type-safe tool calling with Zod validation, client execution, and UI rendering.

---

## Phase 4: Artifacts 📋 TODO

**Goal**: Support for generative artifacts — content types that AI models produce beyond plain text (code, images, structured data, diagrams).

**Dependencies**: Phase 2

| # | Item | Status |
| - | ---- | ------ |
| 1 | Define artifact content types (code, image, chart, table, svg, mermaid) | 📋 |
| 2 | Implement `useArtifact` hook (parse, stream, render, download) | 📋 |
| 3 | Build `ArtifactCard` component (preview card with content type badge) | 📋 |
| 4 | Build `ArtifactViewer` component (full-screen viewer with toolbar) | 📋 |
| 5 | Add syntax highlighting integration (Shiki) | 📋 |
| 6 | Implement Mermaid diagram rendering | 📋 |
| 7 | Add download/export functionality per content type | 📋 |
| 8 | Implement artifact versioning (iterate with model) | 📋 |
| 9 | Write tests for artifact parsing and rendering | 📋 |
| 10 | Create example: code generation with artifacts | 📋 |
| 11 | Publish updated packages | 📋 |

**Deliverables**: Artifact components and hooks for rich AI-generated content.

---

## Phase 5: Voice 📋 TODO

**Goal**: Speech-to-text and text-to-speech capabilities for multimodal AI interactions.

**Dependencies**: Phase 2

| # | Item | Status |
| - | ---- | ------ |
| 1 | Implement speech-to-text (STT) hook with Web Speech API and cloud fallbacks | 📋 |
| 2 | Implement text-to-speech (TTS) hook with streaming audio output | 📋 |
| 3 | Build `VoiceRecorder` component (record, pause, stop, visualizer) | 📋 |
| 4 | Add Voice Activity Detection (VAD) for automatic speech detection | 📋 |
| 5 | Implement audio visualization (waveform, levels) | 📋 |
| 6 | Add push-to-talk mode alongside VAD mode | 📋 |
| 7 | Integrate voice with `useChat` (voice input → text → model → voice output) | 📋 |
| 8 | Accessibility: captions, transcripts, volume control | 📋 |
| 9 | Write tests for voice hooks and components | 📋 |
| 10 | Create example: voice-enabled chat | 📋 |
| 11 | Publish updated packages | 📋 |

**Deliverables**: Voice I/O components with STT, TTS, and VAD.

---

## Phase 6: Agents 📋 TODO

**Goal**: Higher-level agent abstractions for autonomous multi-step AI workflows.

**Dependencies**: Phase 3 (Tool Calling)

| # | Item | Status |
| - | ---- | ------ |
| 1 | Design agent loop architecture (observe → plan → act → reflect) | 📋 |
| 2 | Implement `useAgent` hook (goal, steps, tools, memory) | 📋 |
| 3 | Build agent memory system (short-term context + long-term storage) | 📋 |
| 4 | Implement agent planning (break goal into steps) | 📋 |
| 5 | Add agent step visualization component | 📋 |
| 6 | Implement agent interruption and human-in-the-loop | 📋 |
| 7 | Build agent configuration (model, tools, system prompt, max steps) | 📋 |
| 8 | Add agent execution tracing | 📋 |
| 9 | Write tests for agent loop and memory | 📋 |
| 10 | Create example: research agent | 📋 |
| 11 | Publish updated packages | 📋 |

**Deliverables**: Agent hooks and components for autonomous multi-step AI workflows.

---

## Phase 7: DevTools 📋 TODO

**Goal**: Developer tooling for debugging, inspecting, and optimizing AI integrations.

**Dependencies**: Phase 2, Phase 3

| # | Item | Status |
| - | ---- | ------ |
| 1 | Build DevTools inspector panel component | 📋 |
| 2 | Implement streaming debugger (view raw SSE frames, latency, chunks) | 📋 |
| 3 | Build tool call trace viewer (timeline of all tool invocations) | 📋 |
| 4 | Implement message inspector (view raw message payloads) | 📋 |
| 5 | Add token usage dashboard (input/output tokens, cost estimates) | 📋 |
| 6 | Build network waterfall view (request timing, retries, errors) | 📋 |
| 7 | Implement state machine visualizer (live state chart) | 📋 |
| 8 | Add DevTools toggle and overlay system | 📋 |
| 9 | Write tests for DevTools components | 📋 |
| 10 | Publish `@cognikit/react` with DevTools export | 📋 |

**Deliverables**: In-app DevTools panel for debugging AI integrations.

---

## Phase 8: Observability 📋 TODO

**Goal**: Production observability for monitoring, alerting, and cost tracking.

**Dependencies**: Phase 2

| # | Item | Status |
| - | ---- | ------ |
| 1 | Implement OpenTelemetry integration (traces and spans) | 📋 |
| 2 | Add token usage metrics collection | 📋 |
| 3 | Build latency histograms (TTFB, time-to-completion, inter-chunk delay) | 📋 |
| 4 | Implement error rate tracking by error code | 📋 |
| 5 | Add custom span attributes for AI-specific metadata | 📋 |
| 6 | Build observability dashboard (optional, self-hosted) | 📋 |
| 7 | Document observability setup (OTEL collector, export to Datadog/Grafana/etc.) | 📋 |
| 8 | Create example: observability with Grafana | 📋 |
| 9 | Publish updated core with observability exports | 📋 |

**Deliverables**: OpenTelemetry-based observability for production AI monitoring.

---

## Phase 9: Playground 📋 TODO

**Goal**: An interactive playground app showcasing all CogniKit features in one place.

**Dependencies**: Phases 1-8

| # | Item | Status |
| - | ---- | ------ |
| 1 | Scaffold playground app (Next.js App Router) | 📋 |
| 2 | Implement chat demo (streaming, tool calling, artifacts) | 📋 |
| 3 | Implement voice demo (STT, TTS, VAD) | 📋 |
| 4 | Implement agent demo (multi-step workflows) | 📋 |
| 5 | Integrate DevTools panel into playground | 📋 |
| 6 | Add theme switcher (light, dark, system) | 📋 |
| 7 | Add API key configuration UI | 📋 |
| 8 | Implement shareable demo links | 📋 |
| 9 | Deploy to playground.cognikit.dev | 📋 |
| 10 | Add E2E tests for playground | 📋 |

**Deliverables**: Public playground at playground.cognikit.dev.

---

## Phase 10: Templates 📋 TODO

**Goal**: Provide scaffolding and starter templates for the most common AI application patterns.

**Dependencies**: Phases 1-8

| # | Item | Status |
| - | ---- | ------ |
| 1 | Build `create-cognikit` CLI (project scaffolding) | 📋 |
| 2 | Template: Chat Bot (Next.js + CogniKit chat) | 📋 |
| 3 | Template: Customer Support Agent (chat + tool calling + knowledge base) | 📋 |
| 4 | Template: Code Assistant (artifacts + code generation) | 📋 |
| 5 | Template: Voice Assistant (voice I/O) | 📋 |
| 6 | Template: Research Agent (agent loop + tool calling) | 📋 |
| 7 | Template: Minimal (Node.js + core only, no UI framework) | 📋 |
| 8 | Add template tests and CI verification | 📋 |
| 9 | Write template documentation and READMEs | 📋 |
| 10 | Publish `create-cognikit@1.0.0-beta` | 📋 |
| 11 | Release `@cognikit/*@1.0.0-beta` | 📋 |

**Deliverables**: `create-cognikit` CLI with 6 starter templates and v1.0.0-beta release.

---

## Future (Post-1.0)

These items are on our radar but not yet scheduled into a specific phase:

- **Vue adapter** (`@cognikit/vue`) — Vue 3 composables and components
- **Svelte adapter** (`@cognikit/svelte`) — Svelte stores and components
- **Solid adapter** (`@cognikit/solid`) — SolidJS signals and components
- **Multi-model routing** — Intelligent model selection based on cost, latency, capability
- **Caching layer** — Built-in response caching with TTL and invalidation strategies
- **RAG utilities** — Retrieval-augmented generation helpers
- **Prompt management** — Version-controlled prompt templates with A/B testing
- **React Native support** — Mobile-optimized components and native voice integration
- **Edge runtime optimization** — First-class support for Cloudflare Workers, Deno Deploy, Vercel Edge

---

**Status Legend**:
- ✅ Complete
- 🔄 In Progress
- 📋 TODO
- 💡 Proposed

**Last Updated**: July 2026
