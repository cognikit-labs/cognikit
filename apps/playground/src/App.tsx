import { useState, useEffect } from "react";

interface PackageInfo {
  name: string;
  version: string;
  description: string;
}

const PACKAGE_LIST: Omit<PackageInfo, "version">[] = [
  { name: "@cognikit/core", description: "Core primitives for AI applications" },
  { name: "@cognikit/react", description: "React hooks and components" },
  { name: "@cognikit/utils", description: "Shared utility functions" },
  { name: "@cognikit/adapters", description: "Provider adapters" },
  { name: "@cognikit/types", description: "Shared TypeScript types" },
  { name: "@cognikit/tsconfig", description: "Shared TS config presets" },
];

async function resolvePackageVersion(
  pkg: Omit<PackageInfo, "version">,
): Promise<PackageInfo> {
  try {
    const mod = await import(/* @vite-ignore */ `${pkg.name}/package.json`);
    return { ...pkg, version: mod.version ?? "workspace" };
  } catch {
    // Package may not be built yet – fallback gracefully
    return { ...pkg, version: "—" };
  }
}

export default function App() {
  const [packages, setPackages] = useState<PackageInfo[]>([]);
  const [input, setInput] = useState("");
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Promise.all(PACKAGE_LIST.map(resolvePackageVersion)).then(setPackages);
  }, []);

  const handleSend = () => {
    if (!input.trim()) return;

    setLoading(true);
    setResponse("");

    // Simulate a streaming response
    const demoResponse =
      "This is a demo response from the CogniKit Playground. In production, this would stream tokens from your configured AI provider using @cognikit/core and @cognikit/react.";

    let i = 0;
    const interval = setInterval(() => {
      i++;
      setResponse(demoResponse.slice(0, i * 3));
      if (i * 3 >= demoResponse.length) {
        clearInterval(interval);
        setLoading(false);
      }
    }, 30);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="header">
        <div className="header-badge">Playground</div>
        <h1 className="header-title">CogniKit</h1>
        <p className="header-subtitle">
          Experiment with CogniKit packages in real time. Test providers, hooks,
          and streaming responses.
        </p>
      </header>

      {/* Workspace Packages */}
      <section className="card">
        <h2 className="card-title">Workspace Packages</h2>
        <p className="card-subtitle">
          Packages available in this monorepo workspace.
        </p>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Package</th>
                <th>Version</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((pkg) => (
                <tr key={pkg.name}>
                  <td>
                    <code>{pkg.name}</code>
                  </td>
                  <td>
                    {pkg.version === "—" ? (
                      <span className="version-na">not built</span>
                    ) : (
                      <span className="version-badge">{pkg.version}</span>
                    )}
                  </td>
                  <td>{pkg.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Demo Area */}
      <section className="demo-area">
        <h2 className="card-title">Try it out</h2>
        <div className="demo-input-row">
          <input
            type="text"
            className="demo-input"
            placeholder="Type a message and press Enter..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            className="btn-send"
            onClick={handleSend}
            disabled={loading}
            type="button"
          >
            {loading ? "..." : "Send →"}
          </button>
        </div>
        <div className="response-area">
          {response ? (
            <p>{response}</p>
          ) : (
            <p className="response-placeholder">
              Responses will appear here...
            </p>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="footer">
        <p>
          Built with{" "}
          <a href="https://vitejs.dev" target="_blank" rel="noreferrer">
            Vite
          </a>{" "}
          +{" "}
          <a href="https://react.dev" target="_blank" rel="noreferrer">
            React 19
          </a>{" "}
          • CogniKit Monorepo
        </p>
      </footer>
    </div>
  );
}
