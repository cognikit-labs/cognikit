const PACKAGES = [
  {
    name: '@cognikit/core',
    icon: 'C',
    status: 'Implemented',
    description:
      'Talks to your own backend: sends the conversation, streams the reply as typed chunks (CogniKit protocol), assembles the final message, retries, and keeps multi-turn chat state. Framework-agnostic — the foundation every other package builds on. No UI.',
  },
  {
    name: '@cognikit/react',
    icon: 'R',
    status: 'Roadmap',
    description:
      'The primary package most users install: chat, tool-call rendering, artifacts, and voice hooks/components (useChat, useThread, useToolCall, useArtifact, useVoice), plus persistence, accessibility, markdown, and citations rendering.',
  },
  {
    name: '@cognikit/agents',
    icon: 'AG',
    status: 'Roadmap',
    description:
      'Everything agentic: tool registry, tool execution, Zod validation, planning, memory, workflows, human approval, and tracing. Tool calling is an agent capability, not a separate package.',
  },
  {
    name: '@cognikit/devtools',
    icon: 'D',
    status: 'Roadmap',
    description:
      'Developer tooling: inspector, streaming debugger, latency/token-usage/cost analysis, request timeline, state-machine visualization, and observability.',
  },
  {
    name: 'create-cognikit',
    icon: 'CLI',
    status: 'Roadmap',
    description: 'CLI for bootstrapping new CogniKit projects from starter templates.',
  },
] as const;

export default function Packages() {
  return (
    <article className="doc-page">
      <h1>Packages</h1>
      <p className="doc-subtitle">
        CogniKit revolves around five flagship packages instead of many small ones. Only{' '}
        <code>@cognikit/core</code> is implemented today — everything else below is scaffolded and
        tracked on the{' '}
        <a href="https://github.com/cognikit-labs/cognikit/blob/main/ROADMAP.md">Roadmap</a>. See{' '}
        <a href="https://github.com/cognikit-labs/cognikit/blob/main/docs/adr/0003-package-boundaries.md">
          ADR 0003
        </a>{' '}
        for why the package list consolidated from many feature packages down to five.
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
          <code>@cognikit/react</code> — Depends on <code>@cognikit/core</code>. Owns all UI: chat,
          tool-call rendering, artifacts, voice, markdown, and citations; <code>react</code> is a
          peer dependency.
        </li>
        <li>
          <code>@cognikit/agents</code> — Depends on <code>@cognikit/core</code> only. Owns all
          agentic capability: tool registry/execution, planning, memory, workflows, tracing.
        </li>
        <li>
          <code>@cognikit/devtools</code> — Depends on <code>@cognikit/core</code>;{' '}
          <code>react</code> is a peer dependency for its inspector UI. Owns developer tooling and
          observability.
        </li>
        <li>
          <code>create-cognikit</code> — A CLI that scaffolds new projects on top of the above; not
          a runtime dependency of any of them.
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
