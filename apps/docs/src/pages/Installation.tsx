export default function Installation() {
  return (
    <article className="doc-page">
      <h1>Installation</h1>
      <p className="doc-subtitle">
        Add CogniKit to your project and start building AI-powered features immediately.
      </p>

      <h2>Install the Packages</h2>
      <p>
        CogniKit is distributed as a set of packages under the <code>@cognikit</code> scope. Start
        with the core package and add React bindings if you need them:
      </p>

      <h3>pnpm</h3>
      <pre>
        <code>{'pnpm add @cognikit/core @cognikit/react'}</code>
      </pre>

      <h3>npm</h3>
      <pre>
        <code>{'npm install @cognikit/core @cognikit/react'}</code>
      </pre>

      <h3>yarn</h3>
      <pre>
        <code>{'yarn add @cognikit/core @cognikit/react'}</code>
      </pre>

      <h2>Peer Dependencies</h2>
      <p>
        CogniKit packages have the following peer dependencies. Make sure they are installed in your
        project:
      </p>

      <table>
        <thead>
          <tr>
            <th>Package</th>
            <th>Peer Dependencies</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>@cognikit/core</code>
            </td>
            <td>None</td>
          </tr>
          <tr>
            <td>
              <code>@cognikit/react</code>
            </td>
            <td>
              <code>react</code>, <code>react-dom</code> (&ge;19)
            </td>
          </tr>
          <tr>
            <td>
              <code>@cognikit/utils</code>
            </td>
            <td>None</td>
          </tr>
          <tr>
            <td>
              <code>@cognikit/adapters</code>
            </td>
            <td>
              <code>@cognikit/core</code>
            </td>
          </tr>
        </tbody>
      </table>

      <h2>TypeScript</h2>
      <p>
        CogniKit is written in TypeScript and ships with full type definitions. You don&apos;t need
        any additional configuration—just install and import.
      </p>

      <p>
        For the best experience, make sure your <code>tsconfig.json</code> is set up for ESM:
      </p>

      <pre>
        <code>{`{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ES2022",
    "strict": true
  }
}`}</code>
      </pre>

      <h2>Framework Support</h2>
      <p>CogniKit works with any React-based framework or build tool:</p>
      <ul>
        <li>
          <strong>Vite</strong> — Recommended. Fastest setup with ESM by default.
        </li>
        <li>
          <strong>Next.js</strong> — Works with App Router and Pages Router. Configure{' '}
          <code>transpilePackages</code> if needed.
        </li>
        <li>
          <strong>Remix</strong> — Fully compatible out of the box.
        </li>
        <li>
          <strong>Astro</strong> — Use in React islands with no extra config.
        </li>
      </ul>

      <h2>Verifying Installation</h2>
      <p>
        Once installed, you can verify everything is working by importing and creating a provider:
      </p>

      <pre>
        <code>{`import { createProvider } from "@cognikit/core";

const provider = createProvider({
  type: "openai",
  apiKey: "sk-test-key",
});

console.log(provider.type); // "openai"`}</code>
      </pre>

      <blockquote>
        <p>
          If you encounter any issues, make sure you&apos;re using a compatible version of Node.js
          and your package manager is up to date.
        </p>
      </blockquote>
    </article>
  );
}
