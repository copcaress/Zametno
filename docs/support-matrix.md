# Zametno support and acceptance matrix

See the [detailed support matrix and manual acceptance protocol in Russian](support-matrix.ru.md). These are release-candidate checks, not a support claim for version 0.8.0.

- The CI workflow tests clean dependencies, real stdio negotiation/reconnect, Chromium and WebKit with 15 live measured iframes in two synthetic projects, portable process lifecycle, and a verified bundled-runtime installation where available.
- CI targets macOS ARM64 and Intel, Ubuntu 24.04 x64, and Windows Server 2025 x64. Windows packaged installation is explicitly unverified until a verified Windows archive is available. Server CI is not a Windows 11 desktop check.
- Actual Codex, Claude Code, VS Code + Copilot, Cursor, standalone graphical startup and remote local-browser access require their own real-client acceptance. Headless WebKit is not physical Safari. Only confirmed OS/client/architecture combinations may be advertised.
- [Earlier hosted QA run](https://github.com/copcaress/Zametno/actions/runs/53099801279) for commit `30777d1` confirmed source lifecycle, stdio and 15 live measured iframes in both engines on all four runners. Ubuntu x64 also passed packaged acceptance and 90/90 regression tests. macOS ARM64 passed packaged acceptance but had one browser regression; Intel Mac passed 90/90 but the package download failed; Windows passed source acceptance but not the complete regression gate (POSIX mode assertion), and has no verified native package. These results belong to the earlier commit, not the RC3 source candidate. The workflow on `main` runs new checks without publishing a release.
- The workflow does not publish artifacts to a GitHub Release, change repository visibility or use real application data.

[CI workflow](../.github/workflows/platform-acceptance.yml)
