import { useState } from "react";
import GettingStarted from "./pages/GettingStarted";
import Installation from "./pages/Installation";
import Packages from "./pages/Packages";

type Route = "home" | "getting-started" | "installation" | "packages";

const NAV_ITEMS: { route: Route; label: string }[] = [
  { route: "home", label: "Home" },
  { route: "getting-started", label: "Getting Started" },
  { route: "installation", label: "Installation" },
  { route: "packages", label: "Packages" },
];

const FEATURES = [
  {
    icon: "⚡",
    title: "Composable",
    description:
      "Mix and match providers, adapters, and hooks to build exactly the AI experience you need. Every piece is designed to work independently or together.",
  },
  {
    icon: "🌊",
    title: "Streaming First",
    description:
      "Built from the ground up for real-time streaming. Get token-by-token responses with automatic chunking, cancellation, and backpressure handling.",
  },
  {
    icon: "🔌",
    title: "Provider Agnostic",
    description:
      "One unified API across OpenAI, Anthropic, Google, and more. Swap providers without changing your application code.",
  },
  {
    icon: "🪝",
    title: "React Hooks",
    description:
      "First-class React support with `useChat`, `useCompletion`, and `useStream` hooks. Full Suspense and Error Boundary integration.",
  },
  {
    icon: "🌳",
    title: "Treeshakable",
    description:
      "Only ship what you use. Import individual utilities and keep your bundle lean with full ESM and treeshaking support.",
  },
  {
    icon: "🧪",
    title: "Well Tested",
    description:
      "Comprehensive test suite with unit, integration, and E2E tests across all packages. Every feature ships with full coverage.",
  },
];

function LandingPage({ onNavigate }: { onNavigate: (route: Route) => void }) {
  return (
    <>
      {/* Hero */}
      <section className="hero">
        <div className="hero-content">
          <div className="hero-badge">v0.1.0-alpha</div>
          <h1 className="hero-title">CogniKit</h1>
          <p className="hero-tagline">
            React toolkit for AI-native applications.
            Composable, streaming-first, and provider agnostic.
          </p>
          <div className="hero-cta">
            <button
              className="btn btn-primary"
              onClick={() => onNavigate("getting-started")}
              type="button"
            >
              Get Started →
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => onNavigate("installation")}
              type="button"
            >
              Installation
            </button>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="features-section">
        <h2>Why CogniKit?</h2>
        <div className="features-grid">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="feature-card">
              <div className="feature-card-icon">{feature.icon}</div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>("home");

  const renderPage = () => {
    switch (route) {
      case "getting-started":
        return <GettingStarted />;
      case "installation":
        return <Installation />;
      case "packages":
        return <Packages />;
      default:
        return <LandingPage onNavigate={setRoute} />;
    }
  };

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <h1>CogniKit</h1>
          <span>Docs</span>
        </div>
        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.route}
              className={route === item.route ? "active" : ""}
              onClick={(e) => {
                e.preventDefault();
                setRoute(item.route);
              }}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <main className="main-content">{renderPage()}</main>
    </div>
  );
}
