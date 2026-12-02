# Contributing

Thank you for helping. This page says how to build Pixel-Co from source, how to check a change and which rules every change keeps. The design documents in [docs/](docs/) and the decision records in [docs/kararlar/](docs/kararlar/) are in Turkish; code, file names and commit messages are in English. The working name is Seyir, so the command, packages and folders are called `seyir`.

## Ways to help

- **Try it and tell us.** A [bug report](https://github.com/enestanerr/Pixel-Co/issues/new?template=bug_report.yml) with the steps and your agent's version helps the most.
- **Ask for what you miss.** Open a [feature request](https://github.com/enestanerr/Pixel-Co/issues/new?template=feature_request.yml): tell us what you were trying to see or do.
- **Run it on macOS or Linux.** The npm build is meant to work there but has not been tested; a report of what works is very welcome.
- **Improve a translation.** Every interface text lives in the Turkish and English catalogues in `packages/core/src/i18n`.
- **Pick an issue.** Issues labelled `good first issue` are small and self-contained.

## Build and run from source

You need Node.js 24 or newer and pnpm 10.5 (`corepack enable` installs it).

```
pnpm install
pnpm --dir apps/web exec vite build
pnpm seyir start
```

`pnpm seyir <command>` runs the command line from source; Node runs the TypeScript directly. To keep your own records apart while you work, set `SEYIR_HOME` to a temporary folder.

Install scripts are refused unless a package is listed in `package.json` (`strict-dep-builds` in `.npmrc`). If a new dependency stops the install, review its script before listing it.

The desktop app needs the Electron binary once: `node apps/desktop/node_modules/electron/install.js`.

| Command | What it does |
| --- | --- |
| `pnpm check` | Biome, `tsc --noEmit` for every package, the dependency rules, the core tests |
| `pnpm test` | Every test except the live and browser ones |
| `pnpm test:e2e` | The Playwright suite, with recorded event flows |
| `pnpm gate <phase>` | The full gate and its report draft |
| `node tools/pack.ts` | The npm package |
| `node tools/desktop.ts --installer` | The Windows desktop app and its installer |

## Layout

- `packages/core`: event schema, narrator, forecasts, rules. Pure: no file system, network, clock or randomness; it never throws and names no agent.
- `packages/adapters`: everything specific to Claude Code, Codex CLI and Gemini CLI.
- `packages/mapper`: the static analysis behind the project map.
- `packages/engine`: the local server, the store, setup, MCP and the preview.
- `apps/cli`, `apps/web` (the workshop), `apps/desktop` (Electron), `plugin/` (the Claude Code plugin).

## Rules every change keeps

- Project data never leaves the computer. No telemetry. Outside requests stay off by default and carry only a package name and version.
- The server listens on `127.0.0.1` only, every route needs the token, `Host` and `Origin` are checked, and no CORS headers are sent.
- Nothing is written to a person's files without showing the change, asking and keeping a backup; every write can be undone. Pixel-Co never commits, switches branches, edits or reverts a watched project's files. The one exception is the traceability section in `CLAUDE.md` or `AGENTS.md`, written only through setup with the difference shown, a backup and an undo. Checkpoints go into the project's git folder, not its working tree.
- Every text goes through the secret filter; `.env` contents are never read.
- Every number is labelled as measured, estimated or unknown; no number is made up.
- Every interface text is in both catalogues, Turkish and English, and every screen works in the Simple and Expert voices.
- Boundary data is defined with `zod` schemas; no `any`.
- The product name appears only in `packages/core/src/brand.ts`.

## Tests

- Name the test group in the first lines (`// group: ENT-API`) and in the `describe` title.
- Write expected values by hand; never paste the system's own output as the expectation.
- Every rule gets a rejection example.
- Tests use temporary home folders and never touch the real `~/.claude`, `~/.codex`, `~/.gemini` or `~/.seyir`.
- A failing test is fixed, never skipped or loosened.
- Recorded samples are made by hand or scrubbed with `tools/record.ts --scrub`; no real session logs, user names or project names go into the repository.

## Commits and pull requests

- One change per commit; the message is an English imperative sentence with a short body that says why.
- A new dependency or a departure from the documents needs a decision record in `docs/kararlar/`.
- Run `pnpm check` and the tests for what you changed before opening a pull request.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.
