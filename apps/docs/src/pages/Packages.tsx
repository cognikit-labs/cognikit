const PACKAGES = [
  {
    name: '@cognikit/core',
    icon: 'C',
    status: 'Implemented',
    description:
      'Protocol types, streaming pipeline (SSE parsing, chunk decoding, provider adapters), retry, middleware, request dedup, and XState lifecycle state machines. Framework-agnostic — the foundation every other package builds on.',
  },
  {
    name: '@cognikit/react',
    icon: 'R',
    status: 'Roadmap',
    description: 'React hooks and bindings on top of @cognikit/core, starting with useChat.',
  },
  {
    name: '@cognikit/chat',
    icon: 'CH',
    status: 'Roadmap',
    description: 'Chat UI components and hooks (ChatMessages, ChatInput, useThread).',
  },
  {
    name: '@cognikit/tools',
    icon: 'T',
    status: 'Roadmap',
    description: 'Tool/function-calling definitions, schema validation, and execution.',
  },
  {
    name: '@cognikit/agents',
    icon: 'AG',
    status: 'Roadmap',
    description: 'Agent orchestration: observe → plan → act → reflect loops, memory, tool use.',
  },
  {
    name: '@cognikit/artifacts',
    icon: 'AR',
    status: 'Roadmap',
    description:
      'Rendering and management of generative artifacts (code, images, charts, diagrams).',
  },
  {
    name: '@cognikit/voice',
    icon: 'V',
    status: 'Roadmap',
    description: 'Voice input and output components — speech-to-text, text-to-speech, VAD.',
  },
  {
    name: '@cognikit/markdown',
    icon: 'M',
    status: 'Roadmap',
    description: 'Markdown rendering components for AI-generated content.',
  },
  {
    name: '@cognikit/citations',
    icon: 'CI',
    status: 'Roadmap',
    description: 'Citation and source tracking components.',
  },
  {
    name: '@cognikit/devtools',
    icon: 'D',
    status: 'Roadmap',
    description:
      'Developer tooling: streaming debugger, tool-call trace viewer, state machine visualizer.',
  },
  {
    name: '@cognikit/analytics',
    icon: 'AN',
    status: 'Roadmap',
    description: 'Usage analytics and telemetry.',
  },
  {
    name: '@cognikit/observability',
    icon: 'O',
    status: 'Roadmap',
    description: 'OpenTelemetry integration: traces, spans, token/latency metrics.',
  },
  {
    name: '@cognikit/streaming',
    icon: 'S',
    status: 'Roadmap',
    description: 'Standalone streaming utilities.',
  },
  {
    name: '@cognikit/utils',
    icon: 'U',
    status: 'Roadmap',
    description: 'General-purpose utility functions shared across CogniKit packages.',
  },
] as const;

export default function Packages() {
  return (
    <article className="doc-page">
      <h1>Packages</h1>
      <p className="doc-subtitle">
        CogniKit is organized into focused, composable packages. Only <code>@cognikit/core</code> is
        implemented today — everything else below is scaffolded and tracked on the{' '}
        <a href="https://github.com/cognikit-labs/cognikit/blob/main/ROADMAP.md">Roadmap</a>.
      </p>

      <div className="packages-grid">
        {PACKAGES.map((pkg) => (
          <div key={pkg.name} className="package-card">
            <div className="package-card-header">
              <div className="package-card-icon">{pkg.icon}</div>
              <h3>
                <code>{pkg.name}</code>
              </h3>
              <span className={`package-status package-status-${pkg.status.toLowerCase()}`}>
                {pkg.status}
              </span>
            </div>
            <p>{pkg.description}</p>
          </div>
        ))}
      </div>

      <h2>Package Relationships</h2>
      <p>
        <code>@cognikit/core</code> is the only foundation package — everything else depends on it
        directly, or on <code>@cognikit/react</code> for UI-bound packages. See{' '}
        <a href="https://github.com/cognikit-labs/cognikit/blob/main/docs/adr/0003-package-boundaries.md">
          ADR 0003
        </a>{' '}
        for the full dependency graph.
      </p>

      <ul>
        <li>
          <code>@cognikit/core</code> — Zero internal dependencies (one external dependency:{' '}
          <code>xstate</code>). The foundation.
        </li>
        <li>
          <code>@cognikit/react</code> — Depends on <code>@cognikit/core</code>. React-specific
          layer; <code>react</code> is a peer dependency.
        </li>
        <li>
          <code>@cognikit/tools</code>, <code>@cognikit/analytics</code>,{' '}
          <code>@cognikit/observability</code> — Depend on <code>@cognikit/core</code> directly.
        </li>
        <li>
          <code>@cognikit/agents</code> — Depends on <code>@cognikit/core</code>,{' '}
          <code>@cognikit/tools</code>, and <code>@cognikit/streaming</code>.
        </li>
        <li>
          <code>@cognikit/chat</code>, <code>@cognikit/voice</code>, <code>@cognikit/devtools</code>
          , <code>@cognikit/markdown</code>, <code>@cognikit/citations</code> — Depend on{' '}
          <code>@cognikit/react</code> for their UI layer.
        </li>
      </ul>

      <h2>Versioning</h2>
      <p>
        CogniKit packages are versioned <strong>independently</strong> using{' '}
        <a href="https://github.com/changesets/changesets">Changesets</a> — a patch to one package
        does not bump another. Check each package&apos;s own version before assuming compatibility;
        during the pre-1.0 phase, minor version bumps may include breaking changes (see{' '}
        <a href="https://github.com/cognikit-labs/cognikit/blob/main/docs/adr/0005-versioning-strategy.md">
          ADR 0005
        </a>
        ).
      </p>

      <blockquote>
        <p>
          <strong>Tip:</strong> Install only the packages you actually need. Every package is fully
          tree-shakable, so unused code won&apos;t end up in your bundle.
        </p>
      </blockquote>
    </article>
  );
}
