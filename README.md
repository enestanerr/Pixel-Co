<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/logo-dark.png">
  <img alt="Pixel-Co" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/logo-light.png" width="440">
</picture>

### Watch your AI coding agents build your project, as a living pixel studio.

Pixel-Co turns a Claude Code, Codex CLI or Gemini CLI session into a building you can watch.<br>
See who is working, on which part of the project, what changed and what is still missing,<br>
without reading a single line of code. Everything runs on your computer.

[![Preview release](https://img.shields.io/github/v/release/enestanerr/Pixel-Co?include_prereleases&label=preview&color=f7b71d&style=flat-square)](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)
[![CI](https://img.shields.io/github/actions/workflow/status/enestanerr/Pixel-Co/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/enestanerr/Pixel-Co/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-2c8fd6?style=flat-square)](LICENSE)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0b0b0b?style=flat-square)](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)
[![Node 24+](https://img.shields.io/badge/node-24%2B-3dbe4a?style=flat-square)](#run-from-source)
[![No telemetry](https://img.shields.io/badge/telemetry-none-e8382f?style=flat-square)](#privacy-by-design)

**[Download for Windows](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)** ·
[Features](#what-you-get) ·
[How it works](#how-it-works) ·
[Privacy](#privacy-by-design) ·
[Roadmap](#roadmap) ·
[Türkçe](README.tr.md)

<br>

<img alt="The Pixel-Co workshop: the project as a pixel building, the main agent and its helpers moving between floors, a live feed on the right" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop.gif" width="100%">

<sub>A made-up session on the bundled <code>next-notes</code> sample. Each floor is a layer of the project; the agent goes where it works.</sub>

</div>

---

## Why Pixel-Co?

Coding agents now write whole features while you watch a terminal scroll by. Something is reading files, editing, running tests, spinning up helper agents… but what, where, and is it going well?

- **If you don't read code,** the session is a black box. You can't tell real progress from busy work.
- **If you do,** you still can't keep up with five helper agents and a few hundred tool calls.

Pixel-Co is the window into that work. Your project becomes a **pixel building**: every floor is a layer (frontend, API, database, tests, security…). The main agent and its helpers walk to the floor they are working on, speech bubbles say what they are doing, and a live feed tells the story in plain words. Think of it as **your own agent factory, seen through the glass.**

## What you get

<table>
<tr>
<td width="50%" valign="top">

### 🏢 Workshop
The project as a building, live.

- **Floors are layers** of your project, found by reading the code.
- **The crew:** the main agent and every helper agent, each on the floor it works on, with what it is doing right now.
- **Live feed:** "Reading the code", "Changing the interface", "48 tests passed", in plain words.
- **Press a floor** to see who works there now, or what happened there before.
- **Attention strip:** it calls you when the agent waits for your permission or your answer.
- **Fuel:** tokens, estimated cost and your usage limit. Every number says whether it was measured or estimated.

</td>
<td width="50%" valign="top">
<img alt="A floor opened in its window: who works there and what was done" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/floor.png">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/map-light.png">
  <img alt="The project map: layers, how they connect, and where the agent is" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/map-dark.png">
</picture>
</td>
<td width="50%" valign="top">

### 🗺️ Map
The whole project at a glance, without opening a file.

- Pages, API endpoints, database tables, AI model calls, environment variables and libraries, **found by static analysis**. Nothing in your project runs.
- Animated paths show how the layers talk to each other.
- **Follow the agent** and see the trail of this session.
- Lenses for API, Database, Model, Libraries, Environment, Interface, Tests and Security.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🗄️ Database lens
Browse your project's SQLite databases like a database app: tables, row counts, typed columns, pages of rows.

- **Read-only, always.** Files are opened immutable and never changed.
- Columns that may hold secrets (`password_hash`, `token`…) are never read.

</td>
<td width="50%" valign="top">
<img alt="The database lens: tables on the left, rows on the right, a read-only badge" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/database.png">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img alt="The preview journey: the app from its first step to now, with a slider and a strip of moments" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/journey.png">
</td>
<td width="50%" valign="top">

### 🎬 Preview: the journey
*"Wow, look how far we got."*

- **Web apps** run inside Pixel-Co, in a sandboxed frame. At the end of each agent turn (at most once a minute) a frame of the app is kept, so you can scrub or play the app growing from its first screen to now.
- **Desktop and mobile apps:** the screenshots your tests leave behind become the same timeline.
- An API try-out area and checkpoints you can compare.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ❤️ Health
A scorecard per area: version control, running, security, structure, tests, docs, deployment. There is no single overall score, because one number misleads.

- Gaps come with a plain explanation and the file and line they were found in.
- **Hand any gap to the agent as a task:** it waits in a queue the agent takes from over MCP.

</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/health-light.png">
  <img alt="The health scorecard with a bar per area and the task queue" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/health-dark.png">
</picture>
</td>
</tr>
</table>

### And more

- 🛡️ **Safety belt.** Asks before a risky command, stops at a budget you set, keeps checkpoints you can compare, and writes session, day and project reports.
- 🗣️ **Two voices.** *Simple* for people who don't read code, *Expert* with paths, commands and ids.
- 🌍 **Turkish and English**, 🌗 **light and dark**, ⌨️ keyboard and screen-reader friendly.
- 🤝 **Talks to the agent over MCP.** The agent can ask the map, report its plan, take tasks from your queue and ask you a question.
- 🧩 **Inside Claude Code too.** A plugin adds a band and a panel inside Claude Code, in the terminal and in VS Code.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop-light.png">
  <img alt="The workshop in a still frame" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop-dark.png" width="100%">
</picture>
</div>

## Get started

> [!NOTE]
> **Early preview (v0.1.0).** Pixel-Co was built and tested on Windows 11. The agent integrations are tested against recorded samples; live-agent tests are written but were not run for this version. Feedback and bug reports are very welcome.

### Windows app

1. Download **`Pixel-Co-0.1.0-setup.exe`** from the [release page](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0).
2. Run it and choose **Only for me** (no administrator rights needed). The installer is not signed yet, so SmartScreen warns: choose **More info → Run anyway**.
3. Pixel-Co opens on your projects. A short guide reads your agents' session history on this computer and offers to follow sessions live.

The app needs no Node.js for Claude Code. Connecting Codex CLI or Gemini CLI, and the Claude Code status line, need Node.js 24.

### Run from source

You need Node.js 24 or newer and pnpm 10.5 (`corepack enable` installs it).

```bash
git clone https://github.com/enestanerr/Pixel-Co.git
cd Pixel-Co
pnpm install
pnpm --dir apps/web exec vite build
pnpm seyir start
```

The command line is called `seyir`, the project's working name. `pnpm seyir help` lists every command. More in [CONTRIBUTING.md](CONTRIBUTING.md).

### Choose how much it sees

The more you allow, the more Pixel-Co sees. Before going up a level it shows the exact change it will write to the agent's settings and asks you. Going down removes it again.

| Level | Name | What changes on your computer | What you get |
| :---: | --- | --- | --- |
| 0 | Read only | Nothing | History, total usage, map, scorecard |
| 1 | Watch live | Hook and usage-reporting entries in the agent's settings, reporting only to Pixel-Co on this computer | Live building and feed, narration, measured tokens, notifications, forecasts |
| 2 | Talk to the agent | The agent learns Pixel-Co's MCP server | Map queries for the agent, its plan, the task queue, its questions to you |
| 3 | Inside the session | Pixel-Co's Claude Code plugin | A band and a panel inside Claude Code |

| Agent | Levels | Tested with |
| --- | :---: | --- |
| Claude Code | 0–3 | 2.1.329 |
| Codex CLI | 0–2 | 0.171.0 |
| Gemini CLI | 0–2 | 0.70.0 |

## How it works

```mermaid
flowchart LR
    A["Claude Code · Codex CLI · Gemini CLI"] -- "hooks, telemetry, status line" --> E(("Pixel-Co engine<br/>127.0.0.1 only"))
    P[("Your project")] -- "static analysis, read-only" --> E
    E -- "live updates" --> W["Workshop<br/>browser or Windows app"]
    A <-->|"MCP: map, plan, tasks, questions"| E
```

- **The agent reports, Pixel-Co listens.** Documented hooks, OpenTelemetry and the status line feed a local event store. The hooks never wait for Pixel-Co and never block the agent. If Pixel-Co is off, the agent notices nothing.
- **The map comes from reading the code** with tree-sitter. Nothing in your project is executed, and Pixel-Co never commits, switches branches or edits your files.
- **No AI model is called** for the core features. The narration, the forecasts, the map and the scorecard are rules and measurements, so they cost you no tokens.

## Privacy by design

> **Your project never leaves your computer.**

- The engine listens on `127.0.0.1` only. Every request needs a key, `Host` and `Origin` are checked, and no other web page can read the answers.
- What is kept are summaries of what the agent did, usage counts, the map and screenshots. File contents, edits, command output, full prompts and `.env` values are not kept. Every text goes through a secret filter first.
- **No telemetry, no crash reports, no usage statistics.** Outside requests are off. The only one, an opt-in vulnerability lookup, sends package names and versions to OSV and nothing else.
- Every number is labelled **measured**, **estimated** or **unknown**. When there is not enough data, no number is made up.

You can check all of this yourself; the steps and the full threat list are in [SECURITY.md](SECURITY.md).

## Roadmap

- [x] Live workshop, map, health, preview journey, safety belt (v0.1.0)
- [x] Read-only SQLite database lens
- [ ] npm package (`npx`), a signed installer and auto-update
- [ ] macOS and Linux, tested
- [ ] Read-only Postgres lens
- [ ] Approve the agent's permission requests from the workshop
- [ ] More languages for the map: Go, Java, C#, PHP, Ruby
- [ ] Your own scorecard rules
- [ ] Watch agents on a remote machine (SSH, containers)

Have an idea? [Open a feature request](https://github.com/enestanerr/Pixel-Co/issues/new/choose).

## Built by an agent factory, in public

Pixel-Co was itself built by AI coding agents, directed by one developer, following a staged plan with a quality gate at the end of every stage. Every decision is recorded: the plan ([PLAN.md](PLAN.md)), where the project stands ([ILERLEME.md](ILERLEME.md)), the design documents ([docs/](docs/)), the decision records ([docs/kararlar/](docs/kararlar/)) and the daily logs ([docs/Gunluk/](docs/Gunluk/)). These working documents are in Turkish; the code is in English.

## FAQ

<details>
<summary><b>Does my code or data go anywhere?</b></summary>

No. Everything stays on your computer and nothing is sent about you or your use. The one optional outside request, the vulnerability lookup, is off until you turn it on, and it sends only package names and versions.
</details>

<details>
<summary><b>Does it slow my agent down or spend my tokens?</b></summary>

No. The hooks report and move on; they never wait for an answer and time out after 2 seconds. The core features never call a model, so Pixel-Co uses none of your tokens.
</details>

<details>
<summary><b>Do I need to know how to code?</b></summary>

No. That is the point. The *Simple* voice uses no paths, commands or ids, and every card says one thing. Switch to *Expert* when you want the details.
</details>

<details>
<summary><b>Will it change my project?</b></summary>

Pixel-Co never commits, switches branches, edits or reverts your files. It writes to an agent's settings only on the Connection page, after showing you the exact change, with a backup and an undo.
</details>

<details>
<summary><b>Why "Pixel-Co" but the command is <code>seyir</code>?</b></summary>

*Seyir* ("watching the voyage" in Turkish) is the project's working name, and the command, folders and hook names keep it so existing setups don't break. Pixel-Co is the name you see.
</details>

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems privately through [SECURITY.md](SECURITY.md), not in public issues.

If Pixel-Co helps you, **a ⭐ on the repository helps others find it.**

## License

[Apache-2.0](LICENSE). Third-party licences ship with the app.

<sub>Pixel-Co is an independent project. It is not made, endorsed or supported by Anthropic, OpenAI or Google. Claude Code, Codex and Gemini are trademarks of their owners.</sub>
