<div align="center">
  <img src="docs/assets/zametno.png" width="128" alt="Zametno">
  <h1>Zametno</h1>
  <p><strong>Test responsive layouts across 15 live viewports at once.</strong></p>
  <p><a href="https://github.com/copcaress/Zametno/releases/download/v0.8.0/Zametno-macOS.zip"><strong>Previous 0.8.0 for macOS</strong></a> · <a href="README.ru.md">Русский</a></p>
  <p>
    <img alt="macOS" src="https://img.shields.io/badge/macOS-111827?style=flat-square">
    <img alt="Node.js-22%2B" src="https://img.shields.io/badge/Node.js-22%2B-43853d?style=flat-square">
    <img alt="Codex-MCP" src="https://img.shields.io/badge/Codex-MCP-475569?style=flat-square">
    <img alt="Candidate-0.9.0--rc.2" src="https://img.shields.io/badge/Candidate-0.9.0--rc.2-0f766e?style=flat-square">
  </p>
</div>

Zametno is a local responsive design testing tool for web developers. Compare phone, tablet and desktop layouts in live iframes, synchronize interactions and inspect layout issues. The optional Codex plugin shares diagnostic measurements through the Model Context Protocol (MCP).

## Agent-first setup (0.9.0-rc.2 candidate)

Ask your coding agent to install Zametno from an authorized local bundle and provide its trusted SHA-256 manifest digest. Once you approve installation, the verified bundle installs the bundled Node runtime and registers the Codex plugin. Open a new project chat and say **“Launch Zametno”**. The agent discovers your local app, verifies the development server and opens the live board. Inspect the actual ready panes instead of assuming 15 loaded.

- [Agent-first private repository test](docs/agent-first-test.ru.md)
- [Verified bundle installation, doctor, update and removal](docs/agent01-install.ru.md)
- [Claude Code, Copilot, Cursor and generic stdio clients](docs/mcp-clients.ru.md) · [MCP contract](docs/mcp-contract.md)
- [Standalone launch and platform details](docs/platform.ru.md) · [Support and acceptance matrix](docs/support-matrix.md)

The candidate is not yet a published cross-platform release. Local Apple Silicon package/CLI and headless browser acceptance are covered; actual AI client GUI, Intel Mac and Windows/Linux variants are separately gated. Missing Playwright engines do not prevent the regular live board from opening. Scenario execution and evidence transfer require separate permission.

### From source (developer mode)

Install Node.js 22+ and run `npm ci`; `npm start` starts the foreground local server at [127.0.0.1:53780](http://127.0.0.1:53780/). For the portable local session use `npm run session -- start` and `npm run session -- stop`. `npm run setup:mcp` creates a local development installation, not a distributable package. For browser audits run `npx playwright install chromium webkit` after approval.

[Russian guide](README.ru.md) · [Test scenarios](docs/scenarios.ru.md)
