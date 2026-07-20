const PACKAGES = [
  {
    name: "@cognikit/core",
    icon: "C",
    description:
      "Core primitives for building AI applications. Includes providers, stream handling, message types, and the foundational API that all other packages build on.",
  },
  {
    name: "@cognikit/react",
    icon: "R",
    description:
      "React bindings for CogniKit. Provides hooks like useChat, useCompletion, and useStream with full Suspense, Error Boundary, and concurrent rendering support.",
  },
  {
    name: "@cognikit/utils",
    icon: "U",
    description:
      "Shared utility functions for message formatting, token estimation, prompt templating, and other common tasks when working with AI APIs.",
  },
  {
    name: "@cognikit/adapters",
    icon: "A",
    description:
      "Provider adapters for OpenAI, Anthropic, Google, and more. Each adapter normalizes the provider API into a unified interface used by the core.",
  },
  {
    name: "@cognikit/types",
    icon: "T",
    description:
      "Shared TypeScript type definitions used across all CogniKit packages. Includes types for messages, providers, streams, tools, and configuration.",
  },
  {
    name: "@cognikit/tsconfig",
    icon: "TS",
    description:
      "Shared TypeScript configuration presets for CogniKit packages and projects. Provides base tsconfig files for consistent compilation settings.",
  },
];

export default function Packages() {
  return (
    <article className="doc-page">
      <h1>Packages</h1>
      <p className="doc-subtitle">
        CogniKit is organized into focused, composable packages. Each package does
        one thing well.
      </p>

      <div className="packages-grid">
        {PACKAGES.map((pkg) => (
          <div key={pkg.name} className="package-card">
            <div className="package-card-header">
              <div className="package-card-icon">{pkg.icon}</div>
              <h3>
                <code>{pkg.name}</code>
              </h3>
            </div>
            <p>{pkg.description}</p>
          </div>
        ))}
      </div>

      <h2>Package Relationships</h2>
      <p>
        Packages are designed to have minimal dependencies on each other. Here&apos;s
        how they relate:
      </p>

      <ul>
        <li>
          <code>@cognikit/types</code> — Zero dependencies. Types used by
          everything else.
        </li>
        <li>
          <code>@cognikit/core</code> — Depends on <code>@cognikit/types</code>.
          The foundation.
        </li>
        <li>
          <code>@cognikit/adapters</code> — Depends on{" "}
          <code>@cognikit/core</code>. Plugs into providers.
        </li>
        <li>
          <code>@cognikit/react</code> — Depends on <code>@cognikit/core</code>.
          React-specific layer.
        </li>
        <li>
          <code>@cognikit/utils</code> — Standalone utilities with optional core
          types.
        </li>
      </ul>

      <h2>Versioning</h2>
      <p>
        All CogniKit packages share a single version number. When you install
        packages together, they are guaranteed to be compatible. This keeps
        dependency management simple and predictable.
      </p>

      <blockquote>
        <p>
          <strong>Tip:</strong> Install only the packages you actually need.
          Every package is fully treeshakable, so unused code won&apos;t end up in
          your bundle.
        </p>
      </blockquote>
    </article>
  );
}
