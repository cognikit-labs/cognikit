# Security Policy

## Supported Versions

Security updates are provided for the following versions of CogniKit packages:

| Version | Supported          |
| ------- | ------------------ |
| 1.x.x   | ✅ Active support  |
| 0.x.x   | ✅ Active support (pre-release)  |
| < 0.1.0 | ❌ Not supported   |

During the `0.x` pre-release phase, all published versions receive security patches. Once `1.0` is released, the latest minor version of the current major and the previous major (if within 6 months of its final release) are supported.

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, send a detailed report to:

📧 **[security@cognikit.dev](mailto:security@cognikit.dev)**

We take all security reports seriously and will make every effort to address issues quickly and responsibly.

### What to Include

To help us triage and resolve your report efficiently, please include:

- A clear description of the vulnerability
- Steps to reproduce the issue (proof-of-concept code, if possible)
- The affected package(s) and version(s)
- Any potential impact or exploit scenarios you've identified
- Your name/handle for acknowledgment (if desired), or indicate if you prefer to remain anonymous

### What to Expect

1. **Acknowledgment**: You will receive an acknowledgment of your report **within 48 hours**, including a preliminary assessment and next steps.

2. **Triage**: Our security team will validate the report, assess severity, and determine affected versions and packages. We may reach out for additional information during this phase.

3. **Remediation**: We will develop and test a fix. Critical vulnerabilities are typically patched within **7 days**; lower-severity issues are addressed in the next scheduled release.

4. **Disclosure**: Once a fix is available, we will:
   - Publish patched versions to npm
   - Publish a security advisory on GitHub
   - Credit the reporter (unless anonymity is requested)
   - Notify downstream consumers through our release channels

5. **Post-Mortem**: For critical vulnerabilities, we publish a post-mortem detailing the root cause, impact, and prevention measures within 14 days of the fix.

### Disclosure Timeline

| Severity    | Acknowledgment | Fix Target | Public Disclosure |
| ----------- | -------------- | ---------- | ----------------- |
| Critical    | 48 hours       | 7 days     | After fix is released |
| High        | 48 hours       | 14 days    | After fix is released |
| Medium      | 48 hours       | 30 days    | After fix is released |
| Low         | 48 hours       | Next release | After fix is released |

---

## Scope

The following are in scope for our security program:

- `@cognikit/core` — Core runtime and protocol handling
- `@cognikit/react` — React hooks and components
- `create-cognikit` — Project scaffolding CLI
- All example applications and the playground

The following are **out of scope**:

- Vulnerabilities in third-party dependencies that do not affect CogniKit's usage of those dependencies
- Theoretical vulnerabilities without a practical proof-of-concept
- Issues in user-provided API endpoints or model configurations
- Social engineering attacks
- Physical security issues

---

## Security Best Practices for Users

When using CogniKit in production, we recommend:

1. **Never expose API keys in client-side code** — Always proxy requests through your backend
2. **Validate AI-generated content** — Treat model outputs as untrusted; sanitize before rendering
3. **Set rate limits** — Protect your endpoints from abuse with appropriate rate limiting
4. **Keep dependencies updated** — Regularly update `@cognikit` packages to receive security patches
5. **Use Content Security Policy (CSP)** — Restrict script sources and connections appropriately
6. **Enable Subresource Integrity (SRI)** — When loading CogniKit from a CDN, use integrity hashes

---

## Hall of Fame

We gratefully acknowledge the security researchers who have responsibly disclosed vulnerabilities to the CogniKit project:

*(This section will be updated as reports are received and resolved.)*

---

## Contact

- **Security issues**: [security@cognikit.dev](mailto:security@cognikit.dev)
- **General inquiries**: [Discord](https://discord.gg/cognikit) or [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions)
- **PGP Key**: Available upon request for encrypted communication
