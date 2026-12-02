# Seyir plugin for Claude Code

Seyir watches what a coding agent does and tells it in plain words. This plugin is its
connection to Claude Code (level 3):

- **The band**: one row above the prompt with the current step, the phase, the plan's progress,
  the nearest rate limit, open alerts, tasks waiting and a link to the Workshop.
- **The pane** (`/seyir`): four tabs, Now, Plan, Fuel and Attention; a task queued in the
  Workshop can be sent from here ("Send now") or cancelled. The Attention tab shows each task's
  whole text, exactly what "Send now" sends to the agent, so you see it before it goes.
- **The hooks**: the same HTTP hooks level 1 writes into the settings file, so the engine hears
  every session without a settings change. Their address ends in `?via=plugin`, and the MCP
  address too, so the engine can tell they arrive through the plugin.
- **The MCP server**: the engine's tools (`project_map`, `gaps`, `plan_report`, ...).
- **Three skills**: `seyir-plan`, `seyir-eksikler`, `seyir-izlenebilir`.

The band and the pane need the Seyir engine running on this computer (`seyir start`). When it
does not answer, the band says so and counts the session's tool calls; nothing else changes.

## Install

The simplest way is Seyir's own setup, which shows every command and file change first:

```
seyir setup --level 3
```

By hand, from the folder Seyir is installed in:

```
claude plugin marketplace add <Seyir folder>
claude plugin install seyir@seyir --scope user
claude plugin configure seyir@seyir --values-stdin
```

`configure` reads one JSON object of one-line strings, for example
`{"port": "47318", "token": "<connection key>"}`; `seyir setup --level 3` fills in both for you.
To remove it: `claude plugin uninstall seyir@seyir --scope user`, then
`claude plugin marketplace remove seyir`.

Settings:

| Setting | Default | What it does |
| --- | --- | --- |
| `port` | 47318 | The engine's port on 127.0.0.1. |
| `token` | none | The connection key. Kept as a secret. |
| `autoDeliver` | off | Send queued tasks by itself: when a turn ends, the oldest queued task goes as the next prompt. |
| `openOnUrgent` | on | Open the pane by itself, once per session, on an urgent alert; only where Claude Code docks a pane beside the chat (the terminal's fullscreen layout). |

With `autoDeliver` on, a task's text goes to the agent without you seeing it in the pane first;
with it off (the default), a task goes only when you press "Send now" under its whole text.

## Privacy

- Every request goes to `http://127.0.0.1:<port>`, the engine on this computer. Nothing leaves
  the machine, and the engine makes no outbound request.
- The mod sends the session's id and folder, the plugin's version, and the figures Claude Code
  measures (context window, rate limits, cost estimate). For a `Bash` or `PowerShell` call it
  sends the command (its first 8192 characters), for `Write` and `Edit` the file's path, so the
  safety belt can read them; the hooks send the same. It never sends prompts, answers, other tool
  inputs or file contents; the hooks send what level 1 sends, and the engine masks secrets
  before it stores anything.
- The mod never starts a process, reads or writes a file, calls a model or reads the
  environment. It keeps one value of its own: the language of the engine's last answer.
- A tool call is never rewritten and never allowed by the mod. A `Bash`, `PowerShell`, `Write`
  or `Edit` call waits at most 1.5 s for the safety belt; it is refused only by a rule you set
  to "stop", or by your "cancel" to a rule set to "ask". Any other call is only counted and
  handed on at once.
- The Workshop link is the plain local address; it carries no code or key.
- Before the mod draws or sends any of the engine's words, it takes out control characters,
  text-direction marks and other characters that draw nothing.

## What the mod touches

`claude plugin validate --strict plugin` lists the same hooks and calls (checked in CNL-MOD).

<!-- mod-touches:start -->
Hooks:

- `session.start`: registers `/seyir`, starts the 30 s refresh, asks for the first band.
- `session.measure`: hands the measured figures to the engine.
- `turn.complete`: asks for the band; with `autoDeliver`, hands on the oldest task.
- `classic.Notification`: asks for the band.
- `tool.call`: counts the call. A `Bash`, `PowerShell`, `Write` or `Edit` call first asks the
  engine whether a safety belt rule asks or stops it (at most 1.5 s): `stop` refuses the call
  with the engine's words, `ask` asks you, and only "go on" passes it on. Every other answer,
  no answer, and every other tool: the call passes on unchanged.
- `ui.render`: draws its own band row (`AbovePrompt`) and its own pane (`Pane`, id `pane`).
- `command.run`: `/seyir` opens the pane.

Calls:

- `$.command.register`: the `/seyir` command.
- `$.http.fetch`: only `http://127.0.0.1:<port>`: `POST /api/v1/mod/tick`,
  `POST /api/v1/mod/guard`, `POST /api/v1/tasks/<id>/sent`, `POST /api/v1/tasks/<id>/cancel`.
- `$.prompt.submit`: only for "Send now" or `autoDeliver`, with the task's whole text as the
  pane shows it, and only after the engine accepted `sent` for it.
- `$.session.id`, `$.session.cwd`: which session and folder the band is for.
- `$.store.get`, `$.store.set`: the key `lang` alone.
- `$.clock.after`, `$.clock.every`: the answer's time limit, the retry, the refresh.
- `$.ui.invalidate`, `$.ui.resolve`, `$.ui.open`, `$.ui.panes`: drawing the band and the pane.
- `$.ui.ask`: only when a safety belt rule you set to "ask" matched a call, with the engine's
  words and its two labels; never in a `-p` run.
<!-- mod-touches:end -->

Never called: `$.process`, `$.fs`, `$.model`, `$.env`, `$.state`.

## Building

The module Claude Code loads is `hooks/register.js`, built from `src/` with
`node tools/build-plugin.ts` at the repository root and kept in the tree; a test fails while it
differs from a fresh build.
