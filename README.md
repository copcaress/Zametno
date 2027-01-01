<div align="center">
  <img src="docs/assets/zametno.png" width="96" alt="Zametno logo">
  <h1>Zametno</h1>
  <p><strong>See how your app behaves on phones, tablets and desktops — in one live workspace.</strong></p>
  <p><a href="https://github.com/copcaress/Zametno/releases/tag/v0.9.0-rc.2">Download public RC2 (macOS arm64)</a> · <a href="README.ru.md">Русский</a></p>
  <p><img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-43853d?style=flat-square"> <img alt="Local MCP" src="https://img.shields.io/badge/MCP-local-475569?style=flat-square"> <img alt="Main RC3 candidate" src="https://img.shields.io/badge/main-0.9.0--rc.3-0f766e?style=flat-square"></p>
</div>

Zametno is a local responsive-design workspace for developers and their coding agents. Open your running web app, interact with live viewports and turn layout or design problems into actionable evidence. No hosted account is required.

![Zametno live responsive workspace](docs/assets/readme-board.png)

*Example: the “Я считаю” budget app on two phones, a tablet and a desktop, using fictional data.*

## What you can do

- **Test responsive layouts.** Start with 15 live screens; add custom sizes (up to 24 screens). Filter phones, tablets and desktop, focus a frame, resize it, zoom, and reset its original width.
- **Compare interactions.** Use the pointer to interact with the app, drag the canvas with Space, and optionally mirror supported actions across screens. Sync starts off and can be restored or disabled for an individual screen.
- **Find and describe problems.** Layout checks flag potential overflow, clipped text, small tap targets and overlapping controls. Select an element and add a visual or behavioral defect even if no layout rule fires. Measurements before and after a fix help confirm the result.
- **Hand off defects to your agent.** Select the saved defects, review their evidence, grant a limited one-use permission, and copy the request for the agent. Nothing is transferred by saving a defect alone.
- **Work comfortably.** Three optional onboarding tips, a Russian/English live-board interface, keyboard navigation, and reduced-motion support.

### From a problem to a fix

![Pinned element and defect capture in Zametno](docs/assets/readme-defect.png)

1. Select the affected element with **Select element** in the bottom toolbar.
2. Add a defect and describe the actual issue. Use the same flow for visual feedback without a measured layout violation.
3. Open **Defects**, select the items and review the diagrams, dimensions and allowed style properties. Approve only the intended data and copy the request to your coding agent.

![Review saved defects before authorizing agent access](docs/assets/readme-handoff.png)

Use the pointer (`V`) to interact, hold Space to pan, and press Esc to exit a selection or focused view. `Ctrl/⌘+Z` undoes a canvas position or size change, not changes within your tested app. The logo menu offers language selection and restarts the tips.

## Get started

**With a coding agent:** use a trusted installation bundle, verify its SHA-256 manifest, and approve the installation and client registration. Open a new project chat and ask **“Launch Zametno”**. The agent should use the existing or explicitly approved local development server, open the exact dashboard URL returned by MCP and verify how many screens are ready.

**From source:** Node.js 22+ is required. In a separate checkout:

```sh
git clone https://github.com/copcaress/Zametno.git
cd Zametno
npm ci
npm start
```

Open [127.0.0.1:53780](http://127.0.0.1:53780/) and enter the URL of your running local app, or click **Open demo** to try the included «Я считаю» (I Count) budget app using fictional data. The demo bundles the publicly released 1.5.14 web client on its own loopback origin. Use `npm run session -- start` and `npm run session -- stop` for a managed background session. To register the local developer installation with Codex, run `npm run setup:mcp` with the Codex CLI installed. Install `chromium` and `webkit` with `npx playwright install chromium webkit` for standalone audits; the live board works without them.

## Local and permission-based

The live board is loopback-only. Sync is opt-in and may repeat actions on hidden screens; use test data, not real secrets or production records. Normal forms are submitted once; repeating client-side forms is a separate advanced option. Scenarios require their own reviewed approval. The current-element and saved-defect MCP transfers are separate; permissions are short-lived and revocable. Masked diagrams and permitted measurements are shared instead of raw page contents by default. Local browser profiles are not physical phones, and headless WebKit is not physical Safari. The automated checks do not replace manual review of design or behavior.

## Release status and documentation

`main` contains the **0.9.0-rc.3 source candidate** with the new interface. The downloadable public package is still [RC2 (macOS arm64)](https://github.com/copcaress/Zametno/releases/tag/v0.9.0-rc.2); the older [0.8.0 package](https://github.com/copcaress/Zametno/releases/tag/v0.8.0) is also available. This is not a new binary release or a claim that every OS/client combination has passed acceptance.

- [Agent-first setup and testing](docs/agent-first-test.ru.md) · [Bundle verification, doctor and removal](docs/agent01-install.ru.md)
- [MCP clients](docs/mcp-clients.ru.md) · [MCP contract](docs/mcp-contract.md)
- [Platform launch and support matrix](docs/platform.ru.md) · [Acceptance status](docs/support-matrix.md)
- [Scenario testing](docs/scenarios.ru.md) · [Browser measurement methodology](docs/browser-results.ru.md)

Run `npm test` for local synthetic regression tests. All screenshots above show the disposable demo, not real user data. See [demo provenance and limitations](docs/budget-demo.md).
