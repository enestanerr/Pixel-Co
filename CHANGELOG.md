# Changelog

All notable changes are listed here, newest first. Versions follow semantic versioning; before 1.0 a minor version may break things.

## 0.1.0 (2026-12-02, early preview)

The first public version, as an early preview for Windows.

### Added

- **Workshop:** the project as a pixel building whose floors are its layers; the main agent and each helper agent walk to the floor they work on, with speech bubbles. A floor opens in a window with who works there and what was done. The agent's current state in one sentence, a narrated feed of its steps, and an attention strip for permission requests, questions and errors. Simple and Expert voices, Turkish and English, light and dark.
- **Database lens:** the project's SQLite databases, read only: tables, row counts, typed columns and rows page by page. Columns that may hold secrets are never read.
- **Preview journey:** a frame of a web app after each agent turn (at most once a minute), and the screenshots a desktop or mobile app's tests leave, on one timeline to scrub or play.
- **Usage and limits:** tokens and cost per session, the usage limit with its reset time, and forecasts of time and limits. Every number is labelled as measured, estimated or unknown.
- **Progress:** steps from the project's plan file, with a time range and its basis.
- **Project map:** pages, endpoints, tables, model calls, environment variables and libraries found by static analysis, drawn as a pixel city with moving roads between its layers, with lenses and a trail of what the session touched.
- **Health:** security checks and a scorecard; any finding can be sent to the agent as a task.
- **MCP server:** the agent can query the map, report its plan, take tasks and ask the person a question.
- **Claude Code plugin:** hooks, the MCP entry, skills, and a mod with a band and a panel.
- **Preview bench:** the project's running app, screenshots of its pages and an API try-out area.
- **Safety belt:** questions before risky commands, budget stops, checkpoints with a diff view, session, day and project reports.
- **Codex CLI and Gemini CLI:** sessions on the same screens through hooks and session files.
- **Connection levels 0 to 3;** levels 1 to 3 are written to the agent's settings only after showing the change and asking, with a backup and an undo.
- **Data:** export the records to a file from the workshop or with `seyir data export`; delete them with `seyir data delete` while the engine is stopped (the Windows app has no command: use `npx seyir data delete` or delete the folder).
- **Packages:** a Windows desktop app (`Pixel-Co-0.1.0-setup.exe`) with a tray icon and notifications. The `seyir` npm package (no install scripts, works offline once installed) is built but not published on npm yet.

### Known limitations

- The tests against live agents are written but were not run for this version; the agent integrations are tested with recorded samples (Claude Code 2.1.329, Codex CLI 0.171.0, Gemini CLI 0.70.0).
- The Windows installer is not signed, so SmartScreen warns. The desktop app has no update address yet, so its update check sends nothing.
- The npm package is meant to run on macOS and Linux too but has not been tested there; the desktop app is built for Windows (x64) only.
- Run from `npx`, setup leaves out the status line and the Codex and Gemini CLI hooks, which would point into npx's temporary folder.
- Known security limits (the port while the engine is stopped, the desktop app's engine files, setup backups as full copies, the safety belt as no boundary) are listed in SECURITY.md.
- For Codex, usage and limits are estimates read from its session file.
