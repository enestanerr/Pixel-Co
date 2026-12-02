// English message catalog. Typed against the Turkish keys: a missing or extra key
// is a compile error (BRM-DIL).

import { agentsUiEn } from './agents-ui.ts';
import { bandEn } from './band.ts';
import { budgetEn } from './budget.ts';
import { checkpointsEn } from './checkpoints.ts';
import { contractEn } from './contract.ts';
import { desktopEn } from './desktop.ts';
import { findingsEn } from './findings.ts';
import { glossaryEn } from './glossary.ts';
import { guardEn } from './guard.ts';
import { guardUiEn } from './guard-ui.ts';
import { modEn } from './mod.ts';
import { narratorEn } from './narrator.ts';
import { previewEn } from './preview.ts';
import { previewUiEn } from './preview-ui.ts';
import { reportsEn } from './reports.ts';
import { scorecardEn } from './scorecard.ts';
import { shotsEn } from './shots.ts';
import { tasksEn } from './tasks.ts';
import type { tr } from './tr.ts';
import { uiEn } from './ui.ts';

export const en: Record<keyof typeof tr, string> = {
  ...narratorEn,
  ...glossaryEn,
  ...uiEn,
  ...findingsEn,
  ...scorecardEn,
  ...tasksEn,
  ...contractEn,
  ...bandEn,
  ...modEn,
  ...previewEn,
  ...shotsEn,
  ...previewUiEn,
  ...guardEn,
  ...budgetEn,
  ...checkpointsEn,
  ...reportsEn,
  ...guardUiEn,
  ...agentsUiEn,
  ...desktopEn,
  'common.unknown': 'Unknown',
  'common.measured': 'Measured',
  'common.estimated': 'Estimate',
  'common.lang.tr': 'Turkish',
  'common.lang.en': 'English',
  'common.voice.simple': 'Simple',
  'common.voice.expert': 'Expert',
  'cli.help.usage': 'Usage: {cli} <command> [options]',
  'cli.help.commands': 'Commands:',
  'cli.error.unknownCommand': 'Unknown command: {command}',
  'cli.error.unknownOption': 'Unknown option: {option}',
  'cli.error.storeMigration':
    'The data file could not be upgraded to this version and was left as it was; the previous version of {app} still opens it. The copy taken before the upgrade is in {dir}, its name starting with {file}.bak-.',
  'cli.error.storeTooNew': 'The data file was written by a newer version; update {app}.',
  'cli.help.import': 'import [--dir <folder>]   Imports history from agent session logs',
  'cli.import.none': 'No session logs found: {dir}',
  'cli.import.files': '{files} files checked; {unchanged} had no new lines.',
  'cli.import.rate': 'Recognised lines: {rate}% ({recognized}/{lines}).',
  'cli.import.noLines': 'No new lines to read.',
  'cli.import.agent': '{agent}: {files} files; recognised lines {rate}% ({recognized}/{lines}).',
  'cli.import.agent.none': '{agent}: {files} files; no new lines.',
  'cli.import.waiting': '{n} files changed in the last 30 minutes; they are read once they are quiet.',
  'cli.import.skipped': '{n} files left out: a session watched live, or the compressed copy of a file already read.',
  'cli.import.unreadable': '{n} files could not be read.',
  'cli.import.result': '{sessions} sessions, {events} events added.',
  'cli.import.usage':
    '{model}: {requests} requests · input {input} · output {output} · cache read {cacheRead} · cache write {cacheWrite}',
  'cli.import.estimate': 'Token counts read from session logs are estimates.',
  'cli.import.lowRate': 'The {agent} log format may have changed; some details may be missing.',
  'cli.version': '{app} {version}',
  'cli.help.start': 'start [--foreground] [--no-open]   Starts the engine and opens the workshop in the browser',
  'cli.help.stop': 'stop                       Stops the engine',
  'cli.help.status': 'status                     Engine state, open sessions, connection level',
  'cli.help.setup':
    "setup [--agent <agent>] [--level 1|2|3] [--contract <folder>] [--undo] [--status-line] [--yes]   Connects or disconnects the agent, or a project's contract section",
  'cli.help.doctor':
    'doctor [--rebuild]         Diagnostics to paste when reporting a problem; --rebuild writes summaries again from events',
  'cli.help.data':
    'data export|delete         Exports the records to a file or deletes them (deleting with the engine stopped)',
  'cli.help.statusline': "statusline [--wrap <command>]   Status line bridge (called from the agent's settings)",
  'cli.help.hook':
    'hook <agent>                    Hook bridge for agents with command hooks (called from their hooks)',
  'cli.help.replay':
    'replay <file> [--speed N]   Plays a recorded event flow into the running engine; --print-feed tr|en prints the narration without an engine',
  'cli.start.running': '{app} is running: {url}',
  'cli.start.link': 'If the workshop did not open, use this link (valid for 5 minutes): {link}',
  'cli.start.timeout': 'The engine did not start within {seconds} seconds. Log: {log}',
  'cli.start.busy': 'The records are being deleted or rebuilt right now; try again when that is done.',
  'cli.start.portInUse':
    'Port {port} is used by another program. Set {env} to choose another port; the hooks stay on the old port until you run setup again.',
  'cli.start.foreground': 'The engine runs in this window; press Ctrl+C to stop it.',
  'cli.stop.notRunning': '{app} is not running.',
  'cli.stop.done': '{app} stopped.',
  'cli.stop.noAnswer': 'The engine did not answer the stop request (pid {pid}, port {port}).',
  'cli.status.notRunning': '{app} is not running. To start it: {cli} start',
  'cli.status.running': '{app} is running · pid {pid} · {url}',
  'cli.status.sessions': 'Open sessions: {count}',
  'cli.status.agent': '{agent}: level {level} · hooks {hooks}',
  'cli.status.telemetry': 'usage data {state}',
  'cli.status.statusLine': 'status line {state}',
  'cli.channel.on': 'on',
  'cli.channel.partial': 'partial',
  'cli.channel.off': 'off',
  'cli.channel.foreign': 'pointed elsewhere',
  'cli.channel.wrapped': 'wrapped',
  'cli.setup.level': 'There is no level {level}; nothing was set up. Run with --level 1, --level 2 or --level 3.',
  'cli.setup.agent': 'There is no agent called {agent}; nothing was set up. Choose one of: {choices}.',
  'cli.setup.agentLevel':
    '{agent} has levels 1 and 2 only, and no status line; nothing was set up. Run with --level 1 or --level 2.',
  'cli.setup.commands': 'Commands to run (in this order; the settings files are written after):',
  'cli.setup.commandsByPerson': 'Run these commands yourself; {app} runs none of them:',
  'cli.setup.ran': 'Ran: {command}',
  'cli.setup.commandFailed':
    'A command failed: {command}. The ones before it ran; the settings files were not touched. You can start the setup again.',
  'cli.setup.commandFailed.backup':
    'A command failed: {command}. The ones before it ran; the settings files were not touched, and a backup of each was taken before the commands. You can start the setup again.',
  'cli.setup.notRun': 'Not run: {command}',
  'cli.setup.file': 'File: {file}',
  'cli.setup.confirm': 'Write this change? [y/N]',
  'cli.setup.needYes': 'Could not ask for confirmation; add --yes to apply.',
  'cli.setup.applied': 'Written: {file}',
  'cli.setup.backup': 'Backup: {backup}',
  'cli.setup.cancelled': 'Nothing was written.',
  'cli.setup.changed': 'The file changed after the plan was shown; nothing was written. Try again.',
  'cli.setup.expired': 'The plan expired; nothing was written. Try again.',
  'cli.setup.writeFailed': 'The settings file could not be written; it is unchanged.',
  'cli.setup.warning': 'Warning: {text}',
  'cli.engine.noAnswer': 'The engine did not answer.',
  'cli.doctor.version': '{app} {version} · Node {node} · {platform}',
  'cli.doctor.home': 'Data folder: {dir}',
  'cli.doctor.token': 'Connection key file: {state}',
  'cli.doctor.present': 'present',
  'cli.doctor.missing': 'missing',
  'cli.doctor.port': 'Port: {port} ({source})',
  'cli.doctor.source.env': 'environment variable',
  'cli.doctor.source.config': 'settings file',
  'cli.doctor.source.default': 'default',
  'cli.doctor.engine.running': 'Engine: running (pid {pid}, port {port})',
  'cli.doctor.engine.stopped': 'Engine: not running',
  'cli.doctor.engine.stale': 'Engine: stale lock file (pid {pid} is not running)',
  'cli.doctor.engine.maintenance': 'Engine: stopped; the records are being deleted or rebuilt (pid {pid})',
  'cli.doctor.engine.noAnswer': 'Engine: the process exists but does not answer (pid {pid}, port {port})',
  'cli.doctor.store': 'Database: {size}',
  'cli.doctor.settings': 'Agent settings file: {file} ({state})',
  'cli.doctor.settings.missing': 'missing',
  'cli.doctor.settings.invalid': 'not valid JSON',
  'cli.doctor.settings.ok': 'read',
  'cli.doctor.uptime': 'Up for {uptime} · {queue} events queued · {dropped} events dropped since start',
  'cli.doctor.agentVersion': '{agent} version: {version} (from {channel})',
  'cli.doctor.agentVersion.unknown': '{agent} version: not known yet (read once the agent sends data)',
  'cli.doctor.format': '{channel}: {rate}% recognised over the last {window} records ({received} since start)',
  'cli.doctor.format.low':
    'Warning: the {channel} channel has a low recognition rate; {agent} may have been updated and some information may be missing.',
  'cli.doctor.format.unknown': 'unknown events: {names}',
  'cli.doctor.format.missing': 'missing required fields: {names}',
  'cli.doctor.format.invalid': 'unreadable bodies: {names}',
  'cli.doctor.lastEvent': 'Last event ({channel}): {ago} ago',
  'cli.doctor.rebuild.running': 'The engine is running; stop it first with `{cli} stop`.',
  'cli.doctor.rebuild.empty': 'No database; nothing to write again.',
  'cli.doctor.rebuild.done':
    'Summaries and usage totals written again from the events (sessions: {sessions}, events: {events}).',
  'cli.data.usage':
    'Usage: {cli} data export [--project <folder|id>] --out <file> · {cli} data delete [--project <folder|id>] [--yes]',
  'cli.data.empty': 'Nothing recorded; there is nothing to export or delete.',
  'cli.data.running': 'The engine is running; stop it first with `{cli} stop` to delete.',
  'cli.data.noProject': 'This project is not in the records: {project}',
  'cli.data.exists': 'This file already exists and was not written over: {file}',
  'cli.data.exported': 'Records exported to {file} (projects: {projects}, sessions: {sessions}, events: {events}).',
  'cli.data.willAll':
    'Every record on this computer will be deleted: {projects} projects, {sessions} sessions; the screenshots, settings backups and logs too. Your {app} settings and the setup records stay, so the setup can still be undone.',
  'cli.data.willProject':
    "This project's records will be deleted: {name} ({root}), {sessions} sessions and its screenshots.",
  'cli.data.confirm': 'Delete? This cannot be undone. [y/N]',
  'cli.data.needYes': 'Could not ask for confirmation; add --yes to delete.',
  'cli.data.cancelled': 'Nothing was deleted.',
  'cli.data.deleted': 'Deleted: {projects} projects, {sessions} sessions, {events} events.',
  'cli.data.folders': 'Folders removed: {folders}',
  'cli.data.copies': 'The data file’s copies from before upgrades were removed too: {count}.',
  'cli.data.undoHint': "The agents' settings still carry their entries; to remove them: {cli} setup --undo",
  'cli.doctor.channel.hook': 'hooks',
  'cli.doctor.channel.otel': 'usage data',
  'cli.doctor.channel.statusline': 'status line',
  'cli.doctor.channel.transcript': 'session logs',
  'cli.statusline.on': '{app} ●',
  'cli.statusline.off': '{app} ○',
  'cli.replay.usage': 'Usage: {cli} replay <file> [--speed N | --print-feed tr|en]',
  'cli.replay.badLang': 'Give --print-feed tr or en.',
  'cli.replay.badSpeed': 'Give --speed a number above 0, up to 1000.',
  'cli.replay.unreadable': 'Could not read the file: {file}',
  'cli.replay.empty': 'There is nothing to play in {file}.',
  'cli.replay.invalid': '{count} lines are not replay lines and were skipped: {lines}',
  'cli.replay.done': 'Played {sent} bodies; {failed} failed, {skipped} skipped.',
  'cli.help.scan': 'scan <folder> [--json]     Maps a project folder and prints the summary; nothing is stored',
  'cli.scan.usage': 'Usage: {cli} scan <folder> [--json]',
  'cli.scan.notFolder': 'No such folder: {dir}',
  'cli.scan.failed': 'The folder could not be scanned: {dir}',
  'cli.scan.refused.remote': '{dir} is not on this computer: network and device paths are never read.',
  'cli.scan.refused.broad':
    "{dir} is too broad to be a project: a drive root, a home folder, a system folder or the agent's own data is never scanned.",
  'cli.scan.title': 'Map of {dir}',
  'cli.scan.files': 'Files: {files} · lines read: {lines} · files not read: {skipped} · links not followed: {links}',
  'cli.scan.stack': 'Stack: {list}',
  'cli.scan.subprojects': 'Subprojects: {list}',
  'cli.scan.layers': 'Layers (files): {list}',
  'cli.scan.libraries': 'Libraries: {count} · maybe unused: {unused}',
  'cli.scan.env':
    'Environment variables: {count} · missing from the example file: {missing} · secret-like and sent to the browser: {exposed}',
  'cli.scan.run': 'Run commands:',
  'cli.scan.runLine': '{kind}: {command} ({source}, {path})',
  'cli.scan.more': '… and {count} more commands',
  'cli.scan.coverage': 'Coverage: {languages} · unresolved imports: {unresolved} · partly read files: {partial}',
  'cli.scan.full': 'full',
  'cli.scan.inventory': 'counted only',
  'cli.scan.none': 'none',
  'cli.scan.root': 'root',
  'cli.scan.truncated.file-limit': 'Stopped at the file limit; folders not reached: {dirs}',
  'cli.scan.truncated.time-limit': 'Stopped at the time limit; folders not read: {dirs}',
  'cli.scan.time': 'Scanned in {ms} ms; nothing was stored or sent anywhere.',
  'api.error.unauthorized': 'The connection key is missing or wrong.',
  'api.error.forbidden-origin': 'The request did not come from a local address.',
  'api.error.not-found': 'Not found.',
  'api.error.invalid-request': 'The request is not valid.',
  'api.error.conflict': 'This cannot be done in the current state.',
  'api.error.outside-project': 'The path is outside the project.',
  'api.error.file-hidden': 'This file is sensitive, binary or too large: its contents are not shown.',
  'api.error.too-large': 'The request body is too large.',
  'api.error.unavailable': 'A required component is missing.',
  'setup.blocked.invalidJson':
    'The settings file is not valid JSON; nothing will be written. Fix the file and try again.',
  'setup.blocked.shape': 'The "{field}" field in the settings file has an unexpected shape; nothing will be written.',
  'setup.blocked.link':
    'The settings file is a link; replacing it would break the link, so nothing will be written. Make the change in the file it points to.',
  'setup.warn.disableAllHooks':
    'disableAllHooks is on in the settings file: hooks do not run and there is no live feed.',
  'setup.warn.otherPort': 'The hooks point at another port ({port}); run setup again.',
  'setup.warn.otherToken': 'The connection key in the settings file does not match this engine; run setup again.',
  'setup.warn.statusOld':
    'The status line command points at another path; if that path is gone, the line stays empty. Run setup again: {cli} setup --status-line',
  'setup.warn.managedDisableAll': 'An organisation setting turns off every hook: there is no live feed.',
  'setup.warn.managedHooksOnly':
    'An organisation setting (allowManagedHooksOnly) allows managed hooks only; the {app} hooks will not run.',
  'setup.plan.hooks.add':
    '{agent} will tell {app} on this computer about every step ({events} hook events). Nothing goes to the internet.',
  'setup.plan.hooks.update': 'The {app} hooks will move to port {port}.',
  'setup.plan.token.add': 'A connection key will be written to the env section; it never leaves this computer.',
  'setup.plan.token.update': 'The connection key in the settings file will be replaced with the new one.',
  'setup.plan.telemetry.add':
    '{agent} will send per-request usage (token counts, and the cost where the agent gives it) only to {app} on this computer. Prompts and file contents are not sent.',
  'setup.plan.telemetry.update': 'The usage data address and connection key will be updated.',
  'setup.plan.telemetry.conflict':
    'Already set to other values, not overwritten: {names}. Usage data will not be set up; {app} works from hooks and session logs.',
  'setup.plan.telemetry.own':
    'The settings file has a usage data setting of your own; it is not overwritten. {agent} usage will not come; the live feed still comes through hooks.',
  'setup.plan.statusLine.add':
    'A short {app} line will be added to the terminal status line; usage limits come from it.',
  'setup.plan.statusLine.wrap':
    'Your status line command will be wrapped: its output stays the same, and usage limits also reach {app}.',
  'setup.plan.statusLine.update':
    'The status line command will move to the path of this {app} install; any command it wraps stays as it is.',
  'setup.plan.statusLine.unknown': 'The status line has a form that is not recognised; it will not be touched.',
  'setup.plan.nothing': 'Nothing to change; the connection is already set up.',
  'setup.plan.restart': 'Open {agent} sessions see the change after a restart.',
  'setup.plan.approveHooks': 'In {agent}, type /hooks and approve the new hooks; no live feed comes until you do.',
  'setup.plan.hooks.command': 'The {app} hooks will run from the new program path.',
  'setup.blocked.inlineHooks':
    '{file} holds hooks of your own; {agent} warns when hooks are in two files. Nothing will be written; once your hooks are moved to {hooksFile}, start the setup again.',
  'setup.blocked.hookCommand':
    'The path of {app} or of Node holds a sign that cannot go into a hook command (a line break, % or a quote); nothing will be written. Install {app} in a folder without these signs.',
  'setup.blocked.temporary':
    '{app} is running from npx’s temporary folder. A status line or hook command would point there and break once npm clears it, so nothing will be written. Install {app} for good, then run setup again.',
  'setup.blocked.noNode':
    'This connection needs Node 24 or later on this computer, and none was found. Nothing will be written. Install Node, then open {app} again.',
  'setup.warn.hooksOff':
    'Hooks, or the {app} hooks, are turned off in the {agent} settings; no live feed until you remove that setting.',
  'setup.warn.shell':
    '{agent} runs its hooks with the {shell} shell; there a hook may print an error each time. The hooks are written for sh, bash, zsh, dash or ksh.',
  'setup.blocked.agentHome':
    '{name}, which points to the {agent} folder, is not a full path; {agent} looks for it from whatever folder it starts in. Nothing will be written: make {name} a path that starts with / or a drive letter, then start setup again.',
  'setup.undo.telemetry': 'The {app} usage data setting will be removed.',
  'setup.manual.part':
    'To add it by hand, put this part into {file}, with the key from {tokenFile} in place of <token>. The part: {text}',
  'setup.undo.hooks': 'The {app} hooks will be removed ({count} handlers).',
  'setup.undo.env': 'These environment variables will be removed: {names}.',
  'setup.undo.statusLine.restore': 'The status line will go back to its earlier command.',
  'setup.undo.statusLine.remove': 'The {app} status line will be removed.',
  'setup.undo.nothing': 'There is no {app} connection to remove.',
  'setup.plan.plugin.install':
    'The {app} plugin will be installed for {agent}: band, pane, hooks and MCP entry come in one package. Source folder: {root}',
  'setup.plan.plugin.running':
    'The {app} plugin is running: its band checked in during the last {minutes} minutes. No command will run.',
  'setup.plan.plugin.installed':
    '{app} installed the plugin before; only the port and the connection key are given again. Source folder: {root}',
  'setup.plan.plugin.hooks':
    'The {app} hooks in the settings file will be removed ({count} handlers); the plugin brings the same hooks now.',
  'setup.plan.plugin.mcp': 'The {app} MCP entry in {file} will be removed; the plugin brings its own.',
  'setup.plan.plugin.keep': 'Usage data and the status line stay in the settings file.',
  'setup.plan.plugin.stay':
    'The {app} hooks in the settings file and the MCP entry in {file} stay until the plugin’s own hooks and MCP connection are seen working; an event that comes through both is counted once. Once the plugin runs, start the level 3 setup once more; both are removed then.',
  'setup.plan.plugin.hooksStay':
    'The {app} hooks in the settings file ({count} handlers) stay until the plugin’s own hooks are heard from; the same event is counted once. Once the plugin’s band shows, start the level 3 setup once more.',
  'setup.plan.plugin.mcpStays':
    'The {app} MCP entry in {file} stays until the plugin’s own MCP connection is heard from. Open a new {agent} session, then start the level 3 setup once more.',
  'setup.plan.plugin.byPerson.wrapper':
    '{app} cannot run the {agent} command itself ({file}). Run the commands below yourself.',
  'setup.plan.plugin.byPerson.missing':
    '{app} could not find the {agent} command. Run the commands below yourself in a terminal where {agent} is installed.',
  'setup.plan.plugin.again':
    'Once the plugin runs (its band shows in a new session), start the level 3 setup once more; the hooks and the MCP entry are removed once the plugin is heard from.',
  'setup.blocked.pluginRoot': 'The plugin folder was not found ({file} is missing); level 3 cannot be set up.',
  'setup.blocked.pluginRootShell':
    'The path of the {app} folder ({root}) holds a sign that terminals read differently ($, `, %, a quote or a line break). The commands are not shown, since copied they would run differently. Install {app} in a folder without these signs.',
  'setup.command.marketplaceAdd': 'Adds the {app} folder as a plugin marketplace of {agent}.',
  'setup.command.install': 'Installs the {app} plugin for every project.',
  'setup.command.configure':
    'Gives the plugin the port ({port}) and the connection key; both are passed privately, not on the command line.',
  'setup.command.configure.byPerson':
    'The port ({port}) and the connection key are asked for: enter both in the {agent} /plugin window, under the plugin’s options. The key is written in {tokenFile}.',
  'setup.command.uninstall': 'Removes the {app} plugin.',
  'setup.command.marketplaceRemove': 'Takes the {app} plugin marketplace off the {agent} list.',
  'setup.undo.plugin': 'The {app} plugin will be removed.',
  'setup.undo.plugin.manual': '{app} did not install the plugin; you can remove it in the /plugin window of {agent}.',
};
