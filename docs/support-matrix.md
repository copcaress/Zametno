# Zametno support and acceptance matrix

[Zametno 0.9.0 RC3](https://github.com/copcaress/Zametno/releases/tag/v0.9.0-rc.3) is available for macOS ARM64 (Apple Silicon), macOS Intel x64, Linux x64, and Windows x64 portable. All archives bundle Node.js 22.24.0. See the [detailed support matrix and manual acceptance protocol in Russian](support-matrix.ru.md).

- The [RC3 release gate](https://github.com/copcaress/Zametno/actions/runs/53122553244) for commit `64930d4` passed on all four native runners: macOS ARM64/Intel, Ubuntu 24.04 x64, and Windows Server 2025 x64. It verified the packaged runtime after extraction, process lifecycle, real stdio negotiation and measured live iframe boards in Chromium and WebKit.
- macOS and Linux archives include verified install/doctor/reinstall/uninstall workflows. Windows is a portable ZIP with `start.cmd` and `stop.cmd`; it does not include a system installer or automatic AI-client registration.
- The [separate full regression run](https://github.com/copcaress/Zametno/actions/runs/53123635118) recorded 441 passed, 10 skipped, and one Apple Silicon Chromium animation test failure. Do not equate release-gate success with a completely green regression run.
- Actual Codex, Claude Code, VS Code + Copilot, Cursor, standalone graphical startup and remote local-browser access require their own real-client acceptance. Windows Server CI is not a Windows 11 desktop check; headless WebKit is not physical Safari.
- The CI workflow does not publish a release or change repository visibility.

[CI workflow](../.github/workflows/platform-acceptance.yml)
