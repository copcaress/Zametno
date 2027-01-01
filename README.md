<div align="center">
  <img src="docs/assets/zametno.png" width="128" alt="Zametno">
  <h1>Zametno</h1>
  <p><strong>Test responsive layouts across 15 live viewports at once.</strong></p>
  <p><a href="https://github.com/copcaress/Zametno/releases/download/v0.8.0/Zametno-macOS.zip"><strong>Download for macOS</strong></a> · <a href="README.ru.md">Русский</a></p>
  <p>
    <img alt="macOS" src="https://img.shields.io/badge/macOS-111827?style=flat-square">
    <img alt="Node.js-22%2B" src="https://img.shields.io/badge/Node.js-22%2B-43853d?style=flat-square">
    <img alt="Codex-MCP" src="https://img.shields.io/badge/Codex-MCP-475569?style=flat-square">
    <img alt="Release-0.8.0" src="https://img.shields.io/badge/Release-0.8.0-0f766e?style=flat-square">
  </p>
</div>

Zametno is a local responsive design testing tool for web developers. Compare phone, tablet and desktop layouts in live iframes, synchronize interactions and inspect layout issues. The optional Codex plugin shares diagnostic measurements through the Model Context Protocol (MCP).

## Quick start

1. Install [Node.js](https://nodejs.org/en/download) 22 or later. Download and unzip the macOS release.
2. Open Terminal, type `cd ` with a trailing space, drag the extracted Zametno folder into Terminal and press Enter.
3. Run `npm ci` once. Run `npm start` and leave Terminal open.
4. Open the [dashboard](http://127.0.0.1:53780/). Paste `http://127.0.0.1:53780/demo.html` and click the **Открыть стенд** button below the field to open the board. Use your own local development URL to test your site.
5. Press Ctrl+C in Terminal to stop the server.

This release supports macOS. Windows and Linux are currently unsupported. The interface is in Russian. The panels use your browser's rendering engine and emulate viewport sizes.

## Optional Codex integration

With Codex CLI installed, run `npm run setup:mcp` in the same folder. This registers the local plugin and updates runtime links under `~/.local/share/zametno`. Start a new chat in your project and ask Codex to open Zametno. For Playwright audits run `npx playwright install chromium webkit`.

[Russian guide](README.ru.md) · [Test scenarios](docs/scenarios.ru.md)
