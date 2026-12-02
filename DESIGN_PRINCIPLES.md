# Design Principles

CogniKit is built on a set of deliberate design principles that guide every API decision, component architecture, and code review. These principles ensure consistency, quality, and a coherent developer experience across every package in the ecosystem.

---

## 1. Developer Experience First

### What It Means
Every API surface is designed with the developer in mind. The happy path should be obvious, and the edge cases should be well-documented. Good defaults reduce boilerplate; escape hatches provide full control.

### Why It Matters
Developers choose CogniKit to ship faster. If the library gets in the way, forces unnecessary ceremony, or requires reading source code to understand behavior, we've failed.

### How We Implement It
- Sensible defaults: `useChat()` works with zero configuration for the common case
- Helpful error messages: errors explain _what_ went wrong, _why_, and _how to fix it_
- Clear TypeScript autocompletions: every function, option, and return value is fully typed
- Interactive playground: every feature is demoed at [playground.cognikit.dev](https://playground.cognikit.dev)
- Comprehensive docs: API reference, guides, migration paths, and examples

### What We Avoid
- "Magic" behavior that isn't documented
- Requiring deep internal knowledge to accomplish simple tasks
- Inconsistent naming or patterns across packages

---

## 2. Accessibility by Default (WCAG 2.1 AA)

### What It Means
Every component we ship must have proper ARIA attributes, keyboard navigation, focus management, and screen reader support. Accessibility is not optional, not a plugin, and not something you opt into — it's on by default. (No components exist yet; this is the bar the first ones must meet.)

### Why It Matters
AI-powered interfaces introduce novel interaction patterns that can be deeply inaccessible if not handled carefully. Streaming text, tool call states, and voice interactions all need thoughtful a11y design.

### How We Implement It
- **Keyboard navigation**: All interactive elements are focusable and operable via keyboard
- **ARIA live regions**: Streaming messages announce updates to screen readers
- **Focus management**: Focus moves logically during conversation flows
- **Color contrast**: All default themes meet WCAG AA contrast ratios (4.5:1 minimum)
- **Reduced motion**: Respects `prefers-reduced-motion` for animations and streaming indicators
- **Screen reader labels**: Every icon, button, and status indicator has accessible text

### What We Avoid
- Relying solely on color to convey state
- Auto-advancing content without user control
- Components that break when zoomed to 200%

---

## 3. Composition over Configuration

### What It Means
We provide small, focused primitives that compose together rather than monolithic components controlled by a giant `options` object. You build your UI by combining what you need.

### Why It Matters
AI applications are incredibly diverse. A chat widget for a support bot looks nothing like a code-generation IDE panel. Composition lets you assemble exactly the interface you need without fighting a one-size-fits-all component.

### How We Implement It
- **Hooks provide behavior; components provide presentation**: `useChat()` manages state and streaming; `ChatMessages` renders it. Use either independently.
- **Context providers allow deep customization**: wrap your tree with providers to override behavior at any level
- **Render props and slots**: pass custom rendering functions where needed
- **`asChild` pattern**: components can delegate rendering to a child element for maximum flexibility

### What We Avoid
- Giant config objects with dozens of optional properties
- Components that try to do everything and force opinionated layouts
- Baking assumptions about UI framework, styling, or markup into core logic

---

## 4. Headless Where Possible

### What It Means
Logic and state management are separated from presentation. You get the behavior without the DOM. Render the UI however you want — or don't render it at all and use the logic server-side.

### Why It Matters
Headless architecture enables:
- Using the same logic across different rendering targets (React DOM, React Native, Node.js)
- Custom styling with any CSS framework (Tailwind, styled-components, vanilla CSS)
- Testing logic independently of the DOM

### How We Implement It
- **Hooks return state and handlers, not JSX**: `useChat()` (planned) returns `{ messages, send, stop, status }`
- **Headless components**: a `Chat` component that manages context and children without imposing markup
- **Framework-agnostic core**: `@cognikit/core` has zero DOM dependencies and runs in Node.js, Deno, and Bun

### What We Avoid
- Mixing styling opinions into logic packages
- Forcing a particular CSS library or approach
- Exporting hooks that internally render to the DOM

---

## 5. Framework Agnostic Core

### What It Means
`@cognikit/core` is a pure TypeScript library that works in any JavaScript runtime. It handles types, protocol parsing, streaming pipeline management, and state machines without any framework dependency.

### Why It Matters
The reactive framework landscape evolves quickly. React, Vue, Svelte, Solid, and Qwik all have different paradigms. By keeping the core runtime framework-agnostic, we can build first-class adapters for any framework without rewriting the hard parts — streaming, parsing, error handling, and state machine logic — every time.

### How We Implement It
- `@cognikit/core` has zero runtime dependencies on React, Vue, or any UI framework
- Core types (`Message`, `ToolCall`, `StreamChunk`) are plain interfaces
- State machines are built with XState v5, which is framework-agnostic
- Protocol handlers return async iterables that any consumer can process

### What We Avoid
- Importing framework-specific APIs in core
- Leaking rendering concerns into protocol-level code
- Assuming a DOM environment

---

## 6. React-First UI

### What It Means
Our React binding, `@cognikit/core/react`, delivers the best-in-class experience for React developers. We embrace React idioms — hooks, context, suspense, and server components — and optimize for the React ecosystem.

### Why It Matters
React remains the dominant UI framework for AI applications, especially in the Next.js and Vercel ecosystem. By going deep on React, we can provide a more polished, idiomatic experience than a lowest-common-denominator cross-framework approach.

### How We Implement It
- All React hooks follow the [Rules of Hooks](https://react.dev/warnings/invalid-hook-call-warning)
- Context providers are optimized to minimize re-renders
- Support for React Server Components (RSC) where applicable
- Streaming integration with React Suspense boundaries
- Compatible with React 18+ and Next.js 14+ App Router

### What We Avoid
- Reinventing React patterns that already work well
- Creating "framework abstractions" that hide React concepts
- Shipping components that don't work with concurrent features

---

## 7. Production Ready APIs

### What It Means
Every feature is designed for real-world production use from day one. This means built-in support for streaming, cancellation, retry logic, request deduplication, and clear errors — and, for components, error boundaries.

### Why It Matters
AI applications have unique production challenges: long-running streams, flaky network connections, rate limits, and high latency. A library that only works on localhost with `console.log` debugging doesn't help anyone ship.

### How We Implement It
- **AbortController integration**: every streaming hook accepts an `AbortSignal` and provides an `abort()` method
- **Automatic retry**: configurable retry with exponential backoff for transient failures
- **Error boundaries**: component-level error isolation with recovery strategies
- **Request deduplication**: in-flight dedup for concurrent calls with identical parameters
- **Streaming-first design**: server-sent events with incremental UI updates; off-spec data from the backend becomes a clear error, never a crash

### What We Avoid
- Blocking the main thread during stream processing
- Silently swallowing errors
- Assuming network calls always succeed on the first try

---

## 8. Type Safety First

### What It Means
CogniKit is written in strict TypeScript and designed to provide end-to-end type safety — from the API response to the UI. Generics flow through the entire stack so that your tool call parameters, artifact data, and message metadata are fully typed.

### Why It Matters
AI-generated data is inherently unstructured. TypeScript is your first line of defense against unexpected shapes crashing your UI or producing incorrect results. Strong typing also enables superior autocompletion, refactoring safety, and documentation-as-types.

### How We Implement It
- **`strict: true`** in every `tsconfig.json`
- **Generics propagate** through hooks: `useToolCall<MyParams>()` returns typed params
- **Runtime validation at the network boundary**: every chunk from the backend is checked against the protocol before it reaches typed code
- **Discriminated unions** for message types, stream events, and tool call states
- **`satisfies` and `as const`** used for exhaustive type narrowing
- **No `any`** in public API signatures (internal use only where absolutely necessary)

### What We Avoid
- `as` casts that bypass type checking
- Loosely typed callbacks that lose parameter information
- Exporting `any`-typed APIs

---

## 9. Tree Shakeable

### What It Means
Every package is designed so that bundlers (Webpack, Turbopack, Rollup, esbuild) can eliminate unused code. Importing `useChat` shouldn't pull in the voice recorder, the artifact renderer, and the DevTools panel.

### Why It Matters
Bundle size directly impacts page load performance. AI applications often run on the client side where every kilobyte counts. Tree-shakeability lets developers use the full power of CogniKit without paying for features they don't use.

### How We Implement It
- **Named exports only** (no default exports)
- **Side-effect-free modules**: no code runs at import time beyond defining exports
- **One entry point per package**: subpath exports only if a package grows large enough that tree shaking demonstrably fails
- **No barrel re-exports that defeat tree shaking**: careful internal module structure
- **ESM-first**: packages ship ES module builds as the primary format

### What We Avoid
- Default exports (harder to tree shake predictably)
- Large barrel files that import everything
- Module-level side effects (initialization, global registration)

---

## 10. Minimal Dependencies

### What It Means
Each package depends on as few external libraries as possible. When we do take a dependency, it must be well-maintained, lightweight, and aligned with our values.

### Why It Matters
Every dependency is a liability: security vulnerabilities, breaking changes, version conflicts, and bundle bloat. A lean dependency tree means faster installs, fewer CVEs, and easier upgrades.

### How We Implement It
- **Lean core**: `@cognikit/core` has one runtime dependency (`xstate`); adding another needs a strong reason
- **Peer dependencies**: framework-specific packages (`react`, `vue`) are peer deps, not bundled
- **Evaluated dependencies**: every proposed dependency is reviewed for bundle impact, maintenance status, and API stability
- **Vendored small utilities**: tiny helper functions are written in-house rather than pulling in a package

### What We Avoid
- Taking a dependency for a single utility function
- Depending on unstable (v0.x) packages in core
- Transitive dependency sprawl

---

## 11. Progressive Enhancement

### What It Means
Components work at a baseline level without JavaScript, and become progressively richer as JavaScript loads and executes. We deliver static HTML first, then hydrate interactive behavior.

### Why It Matters
Not all users have fast devices, stable connections, or JavaScript enabled. AI chat experiences should degrade gracefully — showing the message history as static content even if the JS bundle hasn't loaded yet. This principle also improves SEO and initial paint performance.

### How We Implement It
- **Server-renderable components**: message lists can render as static HTML on the server
- **No JS as baseline**: key content is visible without hydration
- **Graceful hydration**: interactive features (send button, streaming indicators) activate progressively
- **Noscript fallbacks**: meaningful content and navigation in `<noscript>` environments

### What We Avoid
- Components that render empty `<div>`s until JS loads
- Requiring JavaScript for content visibility
- Breaking when JavaScript is disabled or slow to load

---

## How We Use These Principles

These principles aren't aspirational — they're operational. Here's how they show up in our workflow:

### In Design Docs
Every RFC or feature proposal must address how the design aligns with relevant principles. If a design violates a principle, the author must justify the trade-off explicitly.

### In Code Review
Reviewers use these principles as a shared rubric. Comments like _"This violates Principle 3 (Composition over Configuration)"_ are common and welcomed. The principles give us a language for discussing API quality.

### In Breaking Changes
When we consider breaking an API, we evaluate whether the change brings us closer to these principles. A breaking change that improves type safety (Principle 8) or reduces dependencies (Principle 10) is easier to justify.

### In Prioritization
The roadmap is shaped by these principles. Features that advance multiple principles simultaneously (e.g., headless chat that improves both composition and framework-agnosticism) get prioritized.

### In Communication
These principles are public and shared with the community. They set expectations for what CogniKit is and isn't. When someone asks "Why doesn't CogniKit do X?", we can point to the relevant principle.

---

**Last Updated**: July 2026
