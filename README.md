<p align="center">
  <h1 align="center">CogniKit</h1>
  <p align="center">
    <strong>React toolkit for AI-native applications</strong>
  </p>
</p>

<p align="center">
  <a href="https://github.com/cognikit-labs/cognikit/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://github.com/cognikit-labs/cognikit"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs Welcome" /></a>
  <a href="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml"><img src="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://discord.gg/cognikit"><img src="https://img.shields.io/badge/discord-join%20chat-5865F2.svg" alt="Discord" /></a>
  <a href="https://www.npmjs.com/org/cognikit"><img src="https://img.shields.io/npm/v/%40cognikit%2Fcore?label=%40cognikit%2Fcore" alt="npm version" /></a>
</p>

---

**CogniKit** is a modular, type-safe, and framework-agnostic toolkit for building AI-powered user interfaces. It provides a core runtime that works anywhere JavaScript runs, paired with a rich set of React components and hooks that make streaming chat, voice, tool calling, and generative artifacts effortless.

---

## Quick Start

```bash
# Install the core and React packages
npm install @cognikit/core @cognikit/react
```

```tsx
import { useChat } from "@cognikit/react";

function ChatApp() {
  const { messages, input, handleInputChange, handleSubmit, isLoading } =
    useChat({
      api: "/api/chat",
    });

  return (
    <div>
      {messages.map((m) => (
        <div key={m.id}>
          <strong>{m.role}:</strong> {m.content}
        </div>
      ))}
      <form onSubmit={handleSubmit}>
        <input value={input} onChange={handleInputChange} disabled={isLoading} />
        <button type="submit" disabled={isLoading}>Send</button>
      </form>
    </div>
  );
}
```

---

## Packages

CogniKit is deliberately built around a small number of flagship packages rather than a sprawl of small ones - install `@cognikit/react` and you get chat, tool-call rendering, artifacts, voice, markdown, and citations in one package. See the [Roadmap](./ROADMAP.md) for how each package's scope grew out of merging what used to be many smaller, standalone packages.

| Package | Description | Version |
| ------- | ----------- | ------- |
| `@cognikit/core` | Protocol types, streaming pipeline, provider adapters, middleware, retry, state machines, and utilities. Framework-agnostic, no UI. | [![npm](https://img.shields.io/npm/v/%40cognikit%2Fcore)](https://www.npmjs.com/package/@cognikit/core) |
| `@cognikit/react` | Everything UI: hooks (`useChat`, `useThread`, `useToolCall`, `useArtifact`, `useVoice`) and components (`ChatMessages`, `ChatInput`, `ToolCallRenderer`, `ArtifactViewer`, `VoiceRecorder`), plus persistence, accessibility, markdown, and citations rendering. | [![npm](https://img.shields.io/npm/v/%40cognikit%2Freact)](https://www.npmjs.com/package/@cognikit/react) |
| `@cognikit/agents` | *(coming soon)* Tool registry, tool execution, Zod validation, planning, memory, workflows, human approval, and tracing. | - |
| `@cognikit/devtools` | *(coming soon)* Inspector, streaming debugger, token usage/cost analysis, request timeline, state machine visualization, and observability. | - |
| `create-cognikit` | *(coming soon)* CLI scaffolding for new CogniKit projects. | - |

Vue, Svelte, and Solid bindings are planned post-1.0 (see [Roadmap](./ROADMAP.md#future-post-10)) but are not part of the core five packages above.

---

## Architecture

CogniKit revolves around five flagship packages instead of many small ones. `@cognikit/react` is UI, `@cognikit/agents` is everything agentic (including tool calling), `@cognikit/devtools` is developer tooling, and `create-cognikit` scaffolds new projects on top of all three - all built on the framework-agnostic `@cognikit/core`.

```
 ┌──────────────────────────────────────────────────────┐
 │                   Your Application                   │
 └────────────────────┬─────────────────────┬───────────┘
                      │                     │
 ┌────────────────────▼──────────┐  ┌───────▼────────────────┐
 │      @cognikit/react          │  │    @cognikit/agents    │
 │  Hooks: useChat, useThread,   │  │  Tool registry & exec, │
 │  useToolCall, useArtifact,    │  │  Zod validation,       │
 │  useVoice                     │◄─┤  planning, memory,     │
 │  Components: ChatMessages,    │  │  workflows, human      │
 │  ChatInput, ToolCallRenderer, │  │  approval, tracing     │
 │  ArtifactViewer, VoiceRecorder│  └───────┬────────────────┘
 │  + persistence, a11y,         │          │
 │    markdown, citations        │          │
 └────────────────┬──────────────┘          │
                  │                         │
 ┌────────────────▼─────────────────────────▼──────────────┐
 │                    @cognikit/core                       │
 │  Types • Streaming (SSE) • Provider adapters •          │
 │  Middleware • Retry • State machines (XState)           │
 └────────────────────────────┬────────────────────────────┘
                              │ (dev-time)
                   ┌──────────▼─────────────┐
                   │   @cognikit/devtools   │
                   │ Inspector, streaming   │
                   │ debugger, token usage, │
                   │ observability          │
                   └────────────────────────┘

              create-cognikit → scaffolds new projects
              on top of core / react / agents / devtools

              Future Adapters (Vue / Svelte / Solid)
```

---

## Design Principles

CogniKit is built on [11 core design principles](./DESIGN_PRINCIPLES.md):

1. **Developer Experience First** - Intuitive APIs, great docs, helpful error messages
2. **Accessibility by Default** - WCAG 2.1 AA out of the box
3. **Composition over Configuration** - Small, composable primitives
4. **Headless Where Possible** - Logic and state separated from presentation
5. **Framework Agnostic Core** - `@cognikit/core` runs anywhere
6. **React-First UI** - Best-in-class React components
7. **Production Ready APIs** - Streaming, aborting, retrying, caching built in
8. **Type Safety First** - Generics, strict null checks, exhaustive switch
9. **Tree Shakeable** - Import only what you use
10. **Minimal Dependencies** - Few external requirements
11. **Progressive Enhancement** - Works without JS, richer with JS

---

## Documentation

- [API Reference](./docs/api/) - Full API documentation
- [Design Principles](./DESIGN_PRINCIPLES.md) - Why we build the way we do
- [API Guidelines](./API_GUIDELINES.md) - Conventions for contributors
- [Roadmap](./ROADMAP.md) - Where we're headed
- [FAQ](./FAQ.md) - Common questions & answers

---

## Community

- 💬 [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions) - Ask questions and share ideas
- 🗨️ [Discord](https://discord.gg/cognikit) - Real-time chat with the community
- 🐛 [Issues](https://github.com/cognikit-labs/cognikit/issues) - Bug reports and feature requests
- 📝 [Contributing](./CONTRIBUTING.md) - How to get involved

---

## Contributing

We welcome contributions of all kinds! Check out the [Contributing Guide](./CONTRIBUTING.md) to get started, and see the [Roadmap](./ROADMAP.md) for current priorities.

---

## License

CogniKit is open source software [licensed as MIT](./LICENSE).
