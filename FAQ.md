# Frequently Asked Questions

## What is CogniKit?

CogniKit is the frontend half of AI chat, for apps that bring their own backend. Your backend — in any language — runs the model, agents, tools and API keys, and streams replies in the small [CogniKit protocol](./docs/protocol.md). `@cognikit/core` sends the conversation, decodes and validates the stream into typed chunks, and assembles the reply; React apps use `useChat` from `@cognikit/core/react`.

---

## How is this different from the Vercel AI SDK?

The AI SDK is a full-stack toolkit: its frontend hooks are designed to work with its own server-side libraries and provider integrations. CogniKit only covers the frontend and a documented wire protocol:

- **Any backend language.** A Python, Go or Java backend implements the protocol directly — no JavaScript server SDK required. The [spec](./docs/protocol.md) includes FastAPI, Express and Web-standard examples.
- **No provider code in CogniKit.** It never calls model providers or decodes their formats; your backend owns that.
- **Strict about the contract.** Off-spec backend output becomes a clear error naming the missing field, instead of silently rendering nothing.

If your backend is already built with the AI SDK in Node.js, its own hooks are likely the better fit.

---

## What frameworks are supported?

**Today**: `@cognikit/core`, which works with any framework or none — browsers, Node.js, Deno, Bun and Cloudflare Workers.

**React**: `useChat` from `@cognikit/core/react` — same package, React 18 or 19.

**Later**: Vue and Svelte bindings, as subpaths of the same package, if there is demand.

---

## When will 1.0 be released?

After the React hook and the backend kit (conformance checker and helpers) are out and have been used in real apps, so the protocol has proven stable. Until then, `0.x` minor versions may contain breaking changes, always documented in the changelog. See the [Roadmap](./ROADMAP.md) for current status.

---

## How do I contribute?

We welcome contributions! Start here:

1. Read the [Contributing Guide](./CONTRIBUTING.md)
2. Browse [open issues](https://github.com/cognikit-labs/cognikit/issues) labeled `good first issue` or `help wanted`
3. Check the [Roadmap](./ROADMAP.md) to see where help is most needed
4. Read the [Design Principles](./DESIGN_PRINCIPLES.md) to understand our approach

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

Once 1.0 is released, we will follow strict semver with clear migration paths for breaking changes.

---

## What model providers does CogniKit support?

CogniKit is **provider-agnostic**. It doesn't ship with built-in model provider integrations. Instead, it defines a standard streaming protocol that any backend can implement.

You bring your own model endpoint — whether that's OpenAI, Anthropic, Google, Mistral, a local Ollama instance, or your own fine-tuned model. CogniKit handles the frontend: streaming display, message management, tool calls, voice, and artifacts.

This keeps CogniKit lightweight, avoids vendor lock-in, and lets you switch providers without changing your frontend code.

---

## Does CogniKit work with Next.js Server Components?

Yes. `useChat` is a client hook (use it in a `'use client'` component). It renders on the server with its initial state, so you can load a saved conversation on the server and pass it as `initialMessages`.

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

In React, `useChat` handles the whole streaming lifecycle for you — connecting, parsing, updating the UI as chunks arrive, stopping and retrying.

---

## I have more questions!

We're here to help:

- 💬 [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions) — For technical questions and ideas
- 🐛 [GitHub Issues](https://github.com/cognikit-labs/cognikit/issues) — For bug reports and feature requests
- 📧 [Email](mailto:hello@cognikit.dev) — For private inquiries

---

**Last Updated**: July 2026
