# Frequently Asked Questions

## What is CogniKit?

CogniKit is a modular, open-source toolkit for building AI-powered user interfaces. It provides framework-agnostic core utilities (streaming, types, state machines) and a rich set of React hooks and components (chat, voice, tool calling, artifacts) that make it fast and easy to build production-ready AI applications.

---

## How is this different from the Vercel AI SDK?

Both CogniKit and the Vercel AI SDK solve similar problems, but with different philosophies:

| | CogniKit | Vercel AI SDK |
| - | ------ | ------------- |
| **Framework support** | Framework-agnostic core with dedicated adapters | React/Vue/Svelte via shared core |
| **Design philosophy** | Headless, composable primitives | Full-stack, integrated with Vercel |
| **Styling** | Bring your own; no styling opinions | Provides styled components |
| **Provider model** | Provider-agnostic; BYO model endpoint | Tight integration with Vercel AI providers |
| **State management** | XState v5 state machines | Internal reactive state |
| **Accessibility** | WCAG 2.1 AA by default on every component | Varies by component |
| **License** | MIT | Apache 2.0 (some packages) |

We designed CogniKit to be the _frontend_ platform — it doesn't prescribe your backend, model provider, or deployment platform. It works with any API that speaks our streaming protocol.

---

## What frameworks are supported?

**Today**: React 18+ (including Next.js App Router and Pages Router, Remix, Vite, and any React-based framework).

**Coming soon**: Vue 3, Svelte 5, and SolidJS adapters are on our post-1.0 roadmap.

The `@cognikit/core` package runs anywhere JavaScript runs — Node.js, Deno, Bun, Cloudflare Workers, and browsers.

---

## When will 1.0 be released?

We're targeting a **v1.0.0-beta** release once Phase 10 (Templates) is complete, followed by a stabilization period. A stable **v1.0.0** will follow after community feedback and any necessary API refinements.

Check the [Roadmap](./ROADMAP.md) for the current phase status. We publish pre-release versions (`0.x.0-alpha`) as each phase completes, so you can start using CogniKit today.

---

## How do I contribute?

We welcome contributions! Start here:

1. Read the [Contributing Guide](./CONTRIBUTING.md)
2. Browse [open issues](https://github.com/cognikit-labs/cognikit/issues) labeled `good first issue` or `help wanted`
3. Join our [Discord](https://discord.gg/cognikit) to discuss ideas before coding
4. Check the [Roadmap](./ROADMAP.md) to see where help is most needed
5. Read the [Design Principles](./DESIGN_PRINCIPLES.md) to understand our approach

For your first contribution, we recommend picking up a documentation improvement or a small bug fix.

---

## Is it free?

Yes. CogniKit is open source under the **MIT license**, which means it's free for personal and commercial use, modification, and distribution. There are no paid tiers, no enterprise licenses, and no plans to introduce them.

We may offer optional paid services in the future (e.g., hosted playground, analytics dashboard), but the core libraries will always remain free and open source.

---

## Can I use this in production?

CogniKit is currently in **pre-release** (`0.x`). While the APIs are being actively developed and may change between minor versions, the code is written to production-quality standards:

- Comprehensive test coverage
- TypeScript strict mode
- Accessibility built in
- Production-ready streaming, error handling, and retry logic

If you're using CogniKit in production during pre-release, we recommend:

- Pinning to exact versions (`0.2.0` not `^0.2.0`)
- Reading the [CHANGELOG](./CHANGELOG.md) before upgrading
- Joining our [Discord](https://discord.gg/cognikit) for upgrade support

Once 1.0 is released, we will follow strict semver with clear migration paths for breaking changes.

---

## What model providers does CogniKit support?

CogniKit is **provider-agnostic**. It doesn't ship with built-in model provider integrations. Instead, it defines a standard streaming protocol that any backend can implement.

You bring your own model endpoint — whether that's OpenAI, Anthropic, Google, Mistral, a local Ollama instance, or your own fine-tuned model. CogniKit handles the frontend: streaming display, message management, tool calls, voice, and artifacts.

This keeps CogniKit lightweight, avoids vendor lock-in, and lets you switch providers without changing your frontend code.

---

## Does CogniKit work with Next.js Server Components?

Yes. The React package is designed to work with React Server Components (RSC) where applicable. The core hooks are client-side (they manage interactive state), but components like `ChatMessages` can receive server-fetched initial data and hydrate on the client.

---

## How do I style the components?

CogniKit components are **headless by default** — they provide behavior and accessibility but ship with minimal styling. You apply your own styles using:

- `className` and `style` props (available on every component)
- CSS Modules
- Tailwind CSS
- styled-components / Emotion
- Any other CSS-in-JS or utility framework

This ensures CogniKit fits into your existing design system rather than forcing you to override opinionated styles.

---

## How does CogniKit handle streaming?

The streaming pipeline in `@cognikit/core` supports:

- **Server-Sent Events (SSE)**: Standard SSE protocol for simple HTTP streaming
- **WebSockets**: For bidirectional streaming and lower latency
- **Incremental parsing**: UI updates as each chunk arrives, not just at the end
- **Abort signals**: Cancel in-flight requests at any time
- **Automatic retry**: Configurable exponential backoff for network failures

The React hooks (`useChat`, `useCompletion`) handle the streaming lifecycle for you — connecting, buffering, parsing, and updating the UI incrementally.

---

## I have more questions!

We're here to help:

- 💬 [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions) — For technical questions and ideas
- 🗨️ [Discord](https://discord.gg/cognikit) — For real-time chat with the team and community
- 🐛 [GitHub Issues](https://github.com/cognikit-labs/cognikit/issues) — For bug reports and feature requests
- 📧 [Email](mailto:hello@cognikit.dev) — For private inquiries

---

**Last Updated**: July 2026
