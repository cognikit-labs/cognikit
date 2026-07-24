# ADR 0006: API Design Philosophy

- **Status:** Accepted
- **Date:** 2025-07-17
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit exposes APIs across multiple surfaces: a framework-agnostic core, framework-specific bindings (starting with React), and developer tooling. The design of these APIs has a direct impact on:

- **Learnability.** How quickly can a new developer become productive?
- **Composability.** Can consumers combine primitives in ways we didn't anticipate?
- **Tree-shakeability.** Does importing one function pull in the entire library?
- **Framework portability.** Can a pattern developed for React be replicated in Vue or Svelte without redesigning the core?
- **Bundle size.** Do consumers pay for code they don't use?

The JavaScript ecosystem provides strong precedent for API design patterns in headless component libraries (TanStack, Radix UI, shadcn/ui, Downshift, React Aria). We must decide which patterns CogniKit adopts and why.

## Decision

We adopt **four core design principles** that govern every public API in CogniKit:

### 1. Hooks-First (or Composables-First in Non-React Frameworks)

Every AI capability is exposed as a **primitive hook** (React) or **composable** (Vue/Svelte). Consumers get full control over rendering — we provide state, actions, and lifecycle events, and the consumer decides what the UI looks like.

A hook never renders any DOM. It returns reactive state and callbacks. The consumer wraps it in their own components, styles, and interaction patterns.

```typescript
// ✅ Good: Hook-first, consumer controls rendering
const { messages, input, handleSubmit, handleInputChange } = useChat({
  api: '/api/chat',
});

return (
  <div>
    {messages.map(m => <Bubble key={m.id} message={m} />)}
    <form onSubmit={handleSubmit}>
      <input value={input} onChange={handleInputChange} />
    </form>
  </div>
);
```

This is in contrast to a monolithic component approach, which we explicitly avoid:

```typescript
// ❌ Avoid: Monolithic component with baked-in rendering
<ChatWidget api="/api/chat" theme="dark" />
```

The hook-first approach is the foundation of TanStack Query (`useQuery`), React Router (`useNavigate`), and many other successful libraries. It maximizes flexibility and minimizes API surface area.

### 2. Headless Components as Optional Convenience

While hooks are the foundation, we recognize that some consumers want faster onboarding. We provide **headless components** that wire up hooks to accessible, unstyled DOM elements. These components:

- Accept a hook's return value as props (or manage the hook internally via a render prop).
- Render semantic HTML with ARIA attributes.
- Do **not** apply any styles (no CSS, no class names, no inline styles beyond what is necessary for accessibility).
- Expose a `asChild` pattern (inspired by Radix UI) so consumers can compose them with their own component primitives.

```typescript
// Headless component example — no styles, just semantics + ARIA
<Chat.Root api="/api/chat">
  <Chat.MessageList>
    {(message) => <Chat.Message value={message} />}
  </Chat.MessageList>
  <Chat.Input />
</Chat.Root>
```

Headless components are **optional and layered above hooks**. If a consumer disagrees with our headless component structure, they can ignore it entirely and use the hooks directly. The headless component must not introduce any behavior that is inaccessible through the hook API.

### 3. No Monolithic Components

We do not ship a single `<AIChatWidget>` that combines state management, rendering, styling, and interaction logic into one component. This pattern may work for demo applications, but it breaks down in production environments where:

- The design system is different from ours.
- The consumer wants to compose AI features with their own components.
- The bundle must be minimal (importing one component should not pull in the entire library).
- Accessibility requirements differ by application.

Every component we ship must have a **single responsibility**. `<Chat.MessageList>` only renders a list of messages. `<Chat.Input>` only renders an input field. `<Chat.Root>` only manages the hook lifecycle and provides context.

### 4. Granular Named Exports — No Default Exports

Every public API function, hook, component, and type is exported as a **named export**. We do not use `export default`.

```typescript
// ✅ Good: Named exports
export { useChat } from './use-chat';
export type { UseChatOptions, UseChatReturn } from './types';

// ❌ Avoid: Default exports
export default function useChat() { ... }
```

**Rationale:**

- Named exports are **tree-shakeable** at the module level. Bundlers like esbuild and Rollup can eliminate unused named exports; they often cannot eliminate unused properties from a default export object.
- Named exports enable **auto-import** in every major editor (VS Code, Zed, WebStorm). Default exports require manual import path selection.
- Named exports make the API surface **greppable and discoverable**. A developer can search for `useChat` and find all usages. A default export named `useChat` in one file but imported as `Chat` in another creates indirection.
- Named exports align with the **ESM standard** and the direction of the JavaScript ecosystem. TypeScript, Node.js, and bundlers increasingly favor named exports.

## Rationale

### Composition over Configuration

The hooks-first approach follows the React (and modern UI framework) principle of **composition over configuration**. Instead of a `<ChatWidget>` component with 50 props (`apiUrl`, `theme`, `onMessage`, `onError`, `renderMessage`, `className`, `placeholder`, `maxTokens`, `temperature`, etc.), we provide `useChat()` and let the consumer compose the pieces. This results in:

- **Smaller API surface.** A hook has one options object and one return object. A monolithic component has dozens of props.
- **Better TypeScript inference.** Return types are fully inferred. Monolithic component props require explicit typing of callbacks and render functions.
- **No "prop drilling" equivalent.** In a monolithic component, every customization must be passed as a prop. With hooks, the consumer has direct access to all state and can pass it to whatever components they want.

### Tree-Shakeability by Construction

Named exports at the package level, plus flagship-package boundaries (ADR 0003), mean that tree-shaking is enforced partly by the architecture and partly by the bundler, depending on the level:

- A consumer who imports `useChat` from `@cognikit/react` should not download `VoiceRecorder` or Mermaid-diagram rendering (named export + bundler dead-code elimination — this is the module-level guarantee, not a package-level one, since chat and voice now share a package).
- A consumer who imports from `@cognikit/react` never downloads `@cognikit/agents` (package-level boundary).

### Framework-Agnostic Core

The hooks-first approach cleanly separates framework-agnostic logic from framework-specific rendering. `@cognikit/core` and `@cognikit/agents` export **pure functions and reactive primitives** that are framework-agnostic. The React package (`@cognikit/react`) exports **React hooks** that wrap those primitives with `useState`, `useEffect`, `useSyncExternalStore`, etc.

When we add Vue support, the Vue package (`@cognikit/vue`) will export **Vue composables** that wrap the same `@cognikit/core`/`@cognikit/agents` primitives with `ref`, `watch`, `onMounted`, etc. The core primitives do not change.

### Ecosystem Precedent

Our design philosophy is not novel — it is the convergence point of several successful libraries:

- **TanStack Query / Table / Router:** Hooks-first, framework-agnostic core, framework adapters for React, Vue, Solid, Svelte.
- **Radix UI:** Headless components with `asChild`, single-responsibility primitives, no styles.
- **shadcn/ui:** Copy-paste components built on Radix primitives — consumers own the rendering.
- **Downshift (PayPal):** Render-prop and hook-based primitives for autocomplete/select/dropdown.
- **React Aria (Adobe):** Hooks-first accessibility primitives with optional headless components.

CogniKit follows this established pattern because it has been proven at scale across thousands of applications.

## Consequences

### Positive

- **Maximum flexibility.** Consumers can build any UI, integrate with any design system, and handle any interaction pattern. CogniKit does not constrain presentation.
- **Small bundle size.** Tree-shaking eliminates unused hooks and components at both the module and package level.
- **Framework portability.** Adding a new framework binding (Vue, Svelte, Solid) requires writing only framework-specific adapters — the core logic is reused entirely.
- **Gradual learning curve.** Beginners can start with headless components for quick results; advanced users can drop down to hooks for full control.
- **TypeScript-native.** Every hook has fully inferred return types. No generics required in the common case. TypeScript is a first-class design target, not an afterthought.

### Negative

- **More API surface area.** A hooks-first library exposes more public functions than a monolithic component library. `@cognikit/react` may expose 20+ hooks and 30+ headless components. This requires excellent documentation and discoverability (search, TSDoc, IDE auto-import).
- **Consumer responsibility for accessibility.** When consumers use hooks directly (not headless components), they must implement their own accessibility attributes. We mitigate this by providing accessibility documentation and by encouraging headless components as the default starting point.
- **Onboarding verbosity.** A 3-line monolithic component is replaced by 15 lines of hook usage + JSX. For demo applications, this is more code. For production applications, the trade-off is overwhelmingly positive because the consumer has full control.

## Alternatives Considered

### Monolithic, Styled Components (e.g., a `<ChatWidget>` with built-in CSS)

**Pros:** Fastest possible onboarding. One component, one import, works immediately. Good for demos and prototypes.

**Cons:** Consumers must accept our design decisions. Styling overrides require CSS specificity battles or a sprawling theming API (`theme={{ colors: { ... }, spacing: { ... }, typography: { ... } }}`). Bundle includes all styles and all features regardless of usage. Drop-in replacement for an existing chat UI is impossible without forking.

**Why rejected:** This is the "demo-ware" anti-pattern. It trades short-term onboarding speed for long-term inflexibility. We may provide a separate `@cognikit/styled` package in the future with opinionated components, but it will be layered above the headless components, not replace them.

### Render Props Only (No Hooks)

**Pros:** Works with class components. More explicit about what is being rendered and when.

**Cons:** Render props are considered a legacy pattern in the React ecosystem. Hooks (since React 16.8) are the standard for sharing stateful logic. Render props create additional nesting ("render prop hell") and are more verbose than hooks. React's own documentation recommends hooks over render props for new code.

**Why rejected:** Hooks are the React standard. Supporting render props would add API surface area and maintenance burden for a pattern the ecosystem has moved away from.

### Default Exports

**Pros:** Fewer characters to type. Some developers prefer `import useChat from '@cognikit/react'`.

**Cons:** Poor tree-shaking. Auto-import ambiguity. Non-standard in the ESM world. The JavaScript ecosystem is converging on named exports (Node.js ESM, Deno, and bundlers all prefer named exports). TypeScript's own recommendation is to prefer named exports.

**Why rejected:** The minor ergonomic convenience of default exports does not outweigh the tree-shaking
and tooling disadvantages.

---

## References

- [TanStack Query: API Design](https://tanstack.com/query/latest/docs/framework/react/overview)
- [Radix UI: Composition Model](https://www.radix-ui.com/docs/primitives/overview/introduction)
- [Downshift: Render Props and Hooks](https://www.downshift-js.com)
- [React Documentation: Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks)
- [TypeScript Handbook: Modules — Default Exports](https://www.typescriptlang.org/docs/handbook/modules.html#default-exports)
