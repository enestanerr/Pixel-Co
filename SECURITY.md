# Security policy

Pixel-Co runs a local server on your computer and keeps a summary of what coding agents do in your projects. A mistake here could expose your commands, file paths or project to a web page or another process, so security reports are welcome.

Pixel-Co's working name is Seyir: the command (`seyir`), the data folder (`~/.seyir`) and the settings (`SEYIR_*`) keep that name.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

Please do not open a public issue.

Report it privately through GitHub: open this repository's **Security** tab and choose **Report a vulnerability**. The report and the discussion stay private until a fix is released.

Useful to include:

- the version (`seyir --version`; in the desktop app, Connection → Updates shows it), the operating system, and whether you used the npm package or the desktop app;
- the steps to reproduce, and what an attacker gains;
- whether it needs a web page the person visits, another user on the same computer, or a crafted project or agent output.

Please do not send real session logs, tokens or other people's data. A minimal sample is enough.

## What is in scope

- The local server: it must listen on `127.0.0.1` only, require the token on every route, check `Host` and `Origin`, and send no CORS headers.
- The secret filter: no secret may reach the store, the log, an API answer, a report or an MCP answer.
- Reading files: nothing outside the project root, and never sensitive files such as `.env`.
- Setup: writing to an agent's settings only after showing the change and asking, with a backup and an undo.
- MCP answers: project content is marked as data and never acts as an instruction.
- The preview: a separate origin, a sandboxed frame, requests only to the project's own port on `127.0.0.1`.
- The desktop app: window isolation, the narrow bridge, the fuses, and what the uninstaller leaves behind.
- Outside requests: off by default; when on, only what the Connection page says goes out.

## Out of scope

- Malicious software running as the same user. It can already read the person's files and the agents' settings; Pixel-Co cannot prevent that and does not claim to.
- Vulnerabilities in the agents themselves, or in the projects Pixel-Co watches. Pixel-Co's Health page reports what it finds in a project; those are the project's issues.

## Known limits

These are known and documented; a report that only restates them is not a new vulnerability.

- **The port while the engine is stopped.** The agent's hooks, telemetry and MCP entry always call the same port on `127.0.0.1`, with the token in a header. While the engine is stopped, another program on the same computer, including one run by another user, can start listening on that port and receive those requests and the token. The agent cannot tell whether the listener is Pixel-Co. Pixel-Co refuses to start when the port is taken, says so, and does not treat an unknown listener as its engine. On a computer shared with other users, keep the engine running or choose another port with `SEYIR_PORT`. If someone else held the port, delete `~/.seyir/token`, start the engine and run `seyir setup` again to write the new token (desktop app: quit, delete the file, open the app and set the level again on the Connection page).
- **The engine files of the Windows app.** The app's own code is loaded only from its integrity-checked `app.asar`. The engine sits next to it as plain files in the install folder and is not checked. The install is per user, so only the same user or an administrator can change those files, which is the out-of-scope case above.
- **Setup backups are full copies.** Before setup writes an agent's settings file, the file is copied to `~/.seyir/backups` as it is, so the change can be undone. If that file holds keys, the copy holds them too. The newest 20 are kept.
- **The safety belt (guard) is not a security boundary.** Its rules are patterns. The agent runs with your rights and can get around them, for example by writing a command to a script and running that. It points out risky steps and keeps a record; the agent's own permission settings and your approval are what protect you.

The threat list and the test that covers each threat are in [docs/20-yerel-guvenlik-ve-gizlilik.md](docs/20-yerel-guvenlik-ve-gizlilik.md) (Turkish).
