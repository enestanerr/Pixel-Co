// Generated from plugin/src by `node tools/build-plugin.ts` (plugin version 0.1.0).
// Do not edit: change plugin/src or packages/core/src/band and build again.
// packages/core/src/brand.ts
const brand = {
	/** Display name. */
	name: "Pixel-Co",
	/** Command name on the user's PATH. */
	cli: "seyir",
	/** Folder under the user's home directory (`~/.seyir`). */
	homeDir: ".seyir",
	/** Name of the MCP server as registered in agent settings. */
	mcpServerName: "seyir",
	/** Claude Code plugin name. */
	pluginName: "seyir",
	/** Name of the plugin marketplace the repository is (.claude-plugin/marketplace.json). */
	marketplaceName: "seyir",
	/** Prefix of every environment variable the product reads (`SEYIR_HOME`, `SEYIR_PORT`...). */
	envPrefix: "SEYIR_",
	/** Default engine port on 127.0.0.1. */
	defaultPort: 47318,
	/** The desktop app's id (Windows notifications, the installer); Enes may change it before the first release. */
	appId: "seyir.desktop"
};
/** Environment variable names derived from the brand prefix. */
const envVar = {
	home: `${brand.envPrefix}HOME`,
	port: `${brand.envPrefix}PORT`,
	lang: `${brand.envPrefix}LANG`,
	logLevel: `${brand.envPrefix}LOG_LEVEL`,
	noOpen: `${brand.envPrefix}NO_OPEN`,
	/** The engine token as the agent settings carry it (docs/06 §2.1). */
	token: `${brand.envPrefix}TOKEN`,
	/** Development and tests only: the published package an unpackaged desktop app starts from (decision 0033). */
	desktopPackage: `${brand.envPrefix}DESKTOP_PACKAGE`,
	/** Tests: the desktop app makes its window but never shows it, so a test run takes no screen or focus. */
	desktopHidden: `${brand.envPrefix}DESKTOP_HIDDEN`
};

// packages/core/src/i18n/band.ts
const bandTr = {
	"band.remaining": "kalan ~{time}",
	"band.limit": "sınır %{percent}",
	"band.limitRunsOut": "sınır %{percent} → ~{time}",
	"band.alerts": "⚠ {count}",
	"band.tasks": "Bekleyen görev: {count}",
	"band.open": "Atölye",
	"band.toolCalls": "Ajan {count} kez araç kullandı",
	"band.toolCalls.one": "Ajan 1 kez araç kullandı",
	"band.started": "Oturum açık",
	"band.down": "{app} cevap vermiyor; kapalıysa aç: uygulama ya da `{cli} start`",
	"band.refused": "{app} anahtarı tanımadı; yeniden kur: Bağlantı sayfasında 3. seviye ya da `{cli} setup --level 3`",
	"band.versions": "{app} sürümleri farklı: motor {engine}, eklenti {plugin}; {app} güncellenmeli",
	"band.unknown": "{app} bu oturumu henüz görmedi",
	"band.command": "{app} panosunu açar",
	"band.paneOpened": "{app} panosu açıldı.",
	"band.pane.title": "{app}",
	"band.tab.now": "Şimdi",
	"band.tab.plan": "Plan",
	"band.tab.fuel": "Yakıt",
	"band.tab.attention": "Dikkat",
	"band.pane.noEngine": "{app} cevap vermiyor; pano cevap gelince dolar. Kapalıysa aç: uygulama ya da `{cli} start`",
	"band.pane.loading": "{app} cevabı bekleniyor…",
	"band.pane.empty.now": "Henüz anlatılacak bir adım yok.",
	"band.pane.empty.plan": "Plan yok. Ajandan plan çıkarmasını iste.",
	"band.pane.empty.fuel": "Ölçüm henüz gelmedi.",
	"band.pane.empty.attention": "Açık uyarı ya da bekleyen görev yok.",
	"band.pane.moreTasks": "Sırada {count} görev daha var; öncekiler gönderilince ya da iptal edilince burada görünür.",
	"band.sendNow": "Şimdi gönder",
	"band.cancel": "İptal",
	"band.sent": "Görev iletildi; ajan boşalınca okur.",
	"band.taskFrom": "Bu görevi {app} iletiyor; kullanıcı Atölye'deki görev kuyruğuna ekledi:",
	"band.fuel.context": "Bağlam",
	"band.fuel.cost": "Maliyet (liste fiyatıyla tahmin)"
};
const bandEn = {
	"band.remaining": "~{time} left",
	"band.limit": "limit {percent}%",
	"band.limitRunsOut": "limit {percent}% → ~{time}",
	"band.alerts": "⚠ {count}",
	"band.tasks": "Tasks waiting: {count}",
	"band.open": "Workshop",
	"band.toolCalls": "The agent used a tool {count} times",
	"band.toolCalls.one": "The agent used a tool once",
	"band.started": "Session open",
	"band.down": "{app} is not answering; if it is closed, open it: the app, or `{cli} start`",
	"band.refused": "{app} did not accept the key; set it up again: level 3 on the Connection page, or `{cli} setup --level 3`",
	"band.versions": "{app} versions differ: engine {engine}, plugin {plugin}; update {app}",
	"band.unknown": "{app} has not seen this session yet",
	"band.command": "Opens the {app} pane",
	"band.paneOpened": "{app} pane opened.",
	"band.pane.title": "{app}",
	"band.tab.now": "Now",
	"band.tab.plan": "Plan",
	"band.tab.fuel": "Fuel",
	"band.tab.attention": "Attention",
	"band.pane.noEngine": "{app} is not answering; the pane fills once it does. If it is closed, open it: the app, or `{cli} start`",
	"band.pane.loading": "Waiting for {app}…",
	"band.pane.empty.now": "Nothing to tell yet.",
	"band.pane.empty.plan": "No plan. Ask the agent to make one.",
	"band.pane.empty.fuel": "No measurement yet.",
	"band.pane.empty.attention": "No open alerts or waiting tasks.",
	"band.pane.moreTasks": "More tasks in line: {count}; they show here once earlier ones are sent or cancelled.",
	"band.sendNow": "Send now",
	"band.cancel": "Cancel",
	"band.sent": "Task handed on; the agent reads it when free.",
	"band.taskFrom": "{app} passes on this task; the user added it to the task queue in the Workshop:",
	"band.fuel.context": "Context",
	"band.fuel.cost": "Cost (list-price estimate)"
};

// packages/core/src/i18n/format.ts
const PLACEHOLDER = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
/** Fills {name} placeholders. A missing parameter leaves the placeholder visible. */
function format(template, params = {}) {
	return template.replace(PLACEHOLDER, (whole, name) => {
		const value = params[name];
		return value === void 0 ? whole : String(value);
	});
}

// packages/core/src/band/layout.ts
/** A band text in the given language, `{app}` and `{cli}` filled from the brand. */
function bandText(lang, key, params = {}) {
	return format((lang === "en" ? bandEn : bandTr)[key], {
		app: brand.name,
		cli: brand.cli,
		...params
	});
}
/** The state mark: never colour alone (docs/13 §3). */
const BAND_MARKS = {
	working: "●",
	waiting: "◐",
	done: "✓",
	failed: "✕"
};
/** Cells of the progress bar. */
const BAR_CELLS = 9;
const FULL = "▮";
const EMPTY = "▯";
/**
* The bar for `done` of `total`: a cell fills only once its whole share is done, so the bar is full
* only when the plan is. Out-of-range input is held to the ends.
*/
function barCells(done, total, cells = 9) {
	const n = Number.isFinite(cells) && cells > 0 ? Math.floor(cells) : 9;
	const share = Number.isFinite(done) && Number.isFinite(total) && total > 0 ? done / total : 0;
	const filled = Math.min(n, Math.max(0, Math.floor(share * n)));
	return FULL.repeat(filled) + EMPTY.repeat(n - filled);
}
/** Columns between two parts as the mod draws them. */
const BAND_GAP = 2;
/** What goes first as the band narrows; the sentence and the rest stay (docs/13 §3). */
const BAND_DROP_ORDER = [
	"remaining",
	"progress",
	"limit"
];
/** The Workshop's page for the project, or its front page; no code or key in the address. */
function workshopHref(port, projectId) {
	const base = `http://127.0.0.1:${port}/`;
	return projectId === void 0 ? base : `${base}#/p/${encodeURIComponent(projectId)}/atolye`;
}
/** Cells a text takes: one per code point (the marks and bar cells are one cell wide). */
function cellWidth(text) {
	return [...text].length;
}
/** The columns a row of parts takes with the gaps between them. */
function bandWidth(parts) {
	if (parts.length === 0) return 0;
	return parts.reduce((sum, p) => sum + cellWidth(p.text), 0) + 2 * (parts.length - 1);
}
function summaryParts(summary, pluginVersion, port) {
	const lang = summary.lang;
	const parts = [{
		kind: "mark",
		text: BAND_MARKS[summary.state],
		state: summary.state
	}, {
		kind: "sentence",
		text: summary.sentence,
		tone: summary.tone
	}];
	if (summary.phase !== void 0 && summary.phase !== "") parts.push({
		kind: "phase",
		text: `· ${summary.phase}`
	});
	const progress = summary.progress;
	if (progress !== void 0) {
		parts.push({
			kind: "progress",
			text: `${barCells(progress.done, progress.total)} ${progress.done}/${progress.total}`,
			done: progress.done,
			total: progress.total
		});
		if (progress.remaining !== void 0 && progress.remaining !== "") parts.push({
			kind: "remaining",
			text: progress.remaining
		});
	}
	if (summary.limit !== void 0) parts.push({
		kind: "limit",
		text: summary.limit.text,
		percent: summary.limit.percent
	});
	if (summary.alerts > 0) parts.push({
		kind: "alerts",
		text: bandText(lang, "band.alerts", { count: summary.alerts }),
		count: summary.alerts
	});
	if (summary.tasks > 0) parts.push({
		kind: "tasks",
		text: bandText(lang, "band.tasks", { count: summary.tasks }),
		count: summary.tasks
	});
	if (summary.version !== pluginVersion) parts.push({
		kind: "versions",
		text: bandText(lang, "band.versions", {
			engine: summary.version,
			plugin: pluginVersion
		})
	});
	parts.push({
		kind: "link",
		text: bandText(lang, "band.open"),
		href: workshopHref(port, summary.projectId)
	});
	return parts;
}
function fallbackParts(reason, lang, toolCalls) {
	const count = Number.isFinite(toolCalls) && toolCalls > 0 ? Math.floor(toolCalls) : 0;
	const parts = [{
		kind: "sentence",
		text: count === 0 ? bandText(lang, "band.started") : count === 1 ? bandText(lang, "band.toolCalls.one") : bandText(lang, "band.toolCalls", { count }),
		tone: "info"
	}];
	if (reason === "down") parts.push({
		kind: "reason",
		text: bandText(lang, "band.down"),
		reason
	});
	if (reason === "refused") parts.push({
		kind: "reason",
		text: bandText(lang, "band.refused"),
		reason
	});
	return parts;
}
/**
* The parts of the band for `columns` cells, in drawing order. Too wide, the time left goes
* first, then the progress bar, then the limit; the sentence is never dropped nor cut (it wraps).
*/
function layoutBand(input, options) {
	let parts = input.kind === "summary" ? summaryParts(input.summary, input.pluginVersion, options.port) : fallbackParts(input.reason, input.lang, input.toolCalls);
	const columns = Number.isFinite(options.columns) ? options.columns : 0;
	for (const kind of BAND_DROP_ORDER) {
		if (bandWidth(parts) <= columns) break;
		parts = parts.filter((p) => p.kind !== kind);
	}
	return parts;
}

// plugin/src/clean.ts
/** A line break in any spelling: LF, CR (CRLF is one), NEL, the line and paragraph separators. */
const BREAKS = /* @__PURE__ */ new Set([
	10,
	13,
	133,
	8232,
	8233
]);
/** Whether a code point is a control or draws nothing. */
function hidden(cp) {
	return cp <= 31 || cp >= 127 && cp <= 159 || cp === 173 || cp === 847 || cp === 1564 || cp === 4447 || cp === 4448 || cp === 6068 || cp === 6069 || cp === 6158 || cp >= 8203 && cp <= 8207 || cp >= 8234 && cp <= 8238 || cp >= 8288 && cp <= 8303 || cp === 12644 || cp >= 55296 && cp <= 57343 || cp >= 65024 && cp <= 65039 || cp === 65279 || cp === 65440 || cp >= 65529 && cp <= 65531 || cp >= 113824 && cp <= 113827 || cp >= 119155 && cp <= 119162 || cp >= 917504 && cp <= 921599;
}
function clean(text, keepBreaks) {
	let out = "";
	let afterCr = false;
	for (const ch of text) {
		const cp = ch.codePointAt(0) ?? 0;
		const crlf = afterCr && cp === 10;
		afterCr = cp === 13;
		if (crlf) continue;
		if (BREAKS.has(cp)) out += keepBreaks ? "\n" : " ";
		else if (cp === 9) out += " ";
		else if (!hidden(cp)) out += ch;
	}
	return out;
}
/** One line of engine text, ready to draw: no controls or invisible marks, no line break. */
function cleanLine(text) {
	return clean(text, false);
}
/** A task's prompt, ready to show and to submit: the same, with its line breaks kept as LF. */
function cleanBlock(text) {
	return clean(text, true);
}
/**
* The engine's answer with every text the mod draws or submits cleaned. Ids and the project id are
* left as they are: they go into addresses only through `encodeURIComponent` and are never drawn.
*/
function cleanReply(reply) {
	const b = reply.band;
	const band = {
		...b,
		version: cleanLine(b.version),
		sentence: cleanLine(b.sentence)
	};
	if (b.phase !== void 0) band.phase = cleanLine(b.phase);
	if (b.progress?.remaining !== void 0) band.progress = {
		...b.progress,
		remaining: cleanLine(b.progress.remaining)
	};
	if (b.limit !== void 0) band.limit = {
		...b.limit,
		text: cleanLine(b.limit.text)
	};
	const p = reply.pane;
	if (p === void 0) return { band };
	return {
		band,
		pane: {
			now: p.now.map((l) => ({
				...l,
				text: cleanLine(l.text)
			})),
			plan: p.plan.map((s) => ({
				...s,
				text: cleanLine(s.text)
			})),
			fuel: p.fuel.map((f) => ({
				...f,
				label: cleanLine(f.label),
				text: cleanLine(f.text)
			})),
			alerts: p.alerts.map((a) => ({
				...a,
				text: cleanLine(a.text)
			})),
			tasks: p.tasks.map((t) => ({
				...t,
				text: cleanLine(t.text),
				prompt: cleanBlock(t.prompt)
			}))
		}
	};
}

// plugin/src/constants.ts
/** How long the mod waits for the engine's answer to a tick. */
const MOD_TICK_WAIT_MS = 2e3;
/** How long the mod waits before asking again after the engine did not answer or refused. */
const MOD_RETRY_MS = 3e4;
/** How often the band's time-bound words are asked for again with no event in between. */
const MOD_REFRESH_MS = 3e4;
/** Tool calls ask for a tick at most this often. */
const TOOL_TICK_MS = 2e3;
/** The pane's id: its `requestId` when drawn. */
const PANE = "pane";
/** The one key the mod keeps in `$.store`: the language of the engine's last answer. */
const LANG_KEY = "lang";
/** The safety belt's question about a tool call (decision 0031 item 9): `MOD_GUARD_PATH`. */
const MOD_GUARD_PATH = "/api/v1/mod/guard";
/** How long a held call waits for the engine's answer: `GUARD_ANSWER_MS`. */
const MOD_GUARD_WAIT_MS = 1500;
/** A longer command is cut to this before it is sent: `MOD_GUARD_INPUT_MAX`. */
const MOD_GUARD_INPUT_MAX = 8192;
/** The longest text a reply may show: `GUARD_REASON_MAX`. */
const MOD_GUARD_TEXT_MAX = 1e3;
/** A longer path is not sent, and the call goes on unasked: `ModGuardRequest.filePath`'s limit. */
const MOD_GUARD_PATH_MAX = 4096;
/** The tools the mod asks about: `GUARD_MATCHER`'s. */
const MOD_GUARD_TOOLS = [
	"Bash",
	"PowerShell",
	"Write",
	"Edit"
];
/** The rules a reply may name: `GUARD_RULES`. */
const MOD_GUARD_RULES = [
	"E-01",
	"E-02",
	"E-03",
	"E-04",
	"E-05",
	"E-06",
	"E-07",
	"E-08",
	"E-09"
];

// plugin/src/draw.ts
const STATE_COLORS = {
	working: "suggestion",
	waiting: "warning",
	done: "success",
	failed: "error"
};
const TONE_COLORS = {
	info: void 0,
	work: void 0,
	wait: "warning",
	good: "success",
	bad: "error",
	risk: "warning"
};
const toned = (tone) => {
	const color = TONE_COLORS[tone];
	return color === void 0 ? {} : { color };
};
function limitColor(percent) {
	if (percent >= 90) return { color: "error" };
	if (percent >= 75) return { color: "warning" };
	return {};
}
function partNode(t, p) {
	const { Text, Link } = t;
	switch (p.kind) {
		case "mark": return h(Text, { color: STATE_COLORS[p.state] }, p.text);
		case "sentence": return h(Text, toned(p.tone), p.text);
		case "phase":
		case "remaining": return h(Text, { dimColor: true }, p.text);
		case "progress": return h(Text, {}, p.text);
		case "limit": return h(Text, limitColor(p.percent), p.text);
		case "alerts":
		case "versions":
		case "reason": return h(Text, { color: "warning" }, p.text);
		case "tasks": return h(Text, { color: "suggestion" }, p.text);
		case "link": return h(Text, {}, h(Link, {
			href: p.href,
			label: p.text
		}));
	}
}
/** The band's row: the parts side by side, wrapping onto a second row rather than cutting. */
function drawBand(t, parts) {
	return h(t.Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: 2
	}, ...parts.map((p) => partNode(t, p)));
}
const TABS = [
	"now",
	"plan",
	"fuel",
	"attention"
];
const TAB_KEYS = {
	now: "band.tab.now",
	plan: "band.tab.plan",
	fuel: "band.tab.fuel",
	attention: "band.tab.attention"
};
const EMPTY_KEYS = {
	now: "band.pane.empty.now",
	plan: "band.pane.empty.plan",
	fuel: "band.pane.empty.fuel",
	attention: "band.pane.empty.attention"
};
const STEP_MARKS = {
	done: {
		mark: "✓",
		color: "success"
	},
	active: {
		mark: "●",
		color: "suggestion"
	},
	pending: {
		mark: "○",
		dimColor: true
	},
	skipped: {
		mark: "–",
		dimColor: true
	},
	blocked: {
		mark: "✕",
		color: "error"
	}
};
/**
* Characters of text the Attention tab draws at most. The host draws the first 100,000 characters
* of a tree and cuts the rest; a task whose prompt would not fit whole is not drawn (nor offered),
* and one line says how many more wait, so nothing "Send now" submits is ever cut on screen.
*/
const PANE_TEXT_BUDGET = 9e4;
/** Whether a task has a prompt to read: one of nothing but spaces is not offered. */
const sendable = (task) => task.prompt.trim() !== "";
function attention(t, v, pane) {
	const { Box, Text, Button } = t;
	const nodes = [];
	const send = bandText(v.lang, "band.sendNow");
	const cancel = bandText(v.lang, "band.cancel");
	let used = 0;
	for (const alert of pane.alerts) {
		const text = `⚠ ${alert.text}`;
		used += text.length;
		nodes.push(h(Text, toned(alert.tone), text));
	}
	for (const [i, task] of pane.tasks.entries()) {
		const done = v.sent.has(task.id);
		const offered = !done && sendable(task);
		const shown = done ? `${task.text} · ${bandText(v.lang, "band.sent")}` : offered ? task.prompt : task.text;
		const cost = shown.length + (offered ? send.length : 0) + (done ? 0 : cancel.length);
		if (used + cost > 9e4) {
			const count = pane.tasks.length - i;
			nodes.push(h(Text, { dimColor: true }, bandText(v.lang, "band.pane.moreTasks", { count })));
			break;
		}
		used += cost;
		if (done) {
			nodes.push(h(Text, { dimColor: true }, shown));
			continue;
		}
		const buttons = [offered ? h(Button, {
			key: `send-${task.id}`,
			label: send,
			variant: "primary",
			onPress: () => v.onSend(task)
		}) : null, h(Button, {
			key: `cancel-${task.id}`,
			label: cancel,
			onPress: () => v.onCancel(task)
		})];
		nodes.push(h(Box, {
			flexDirection: "column",
			marginTop: 1
		}, h(Text, { wrap: "wrap" }, shown), h(Box, {
			flexDirection: "row",
			columnGap: 1
		}, buttons)));
	}
	return nodes;
}
function tabContent(t, v) {
	const { Text } = t;
	const line = (key, style) => [h(Text, style, bandText(v.lang, key))];
	if (v.status === "down") return line("band.pane.noEngine", { color: "warning" });
	if (v.status === "refused") return line("band.refused", { color: "warning" });
	const pane = v.pane;
	if (v.status === "waiting" || pane === void 0) return line("band.pane.loading", { dimColor: true });
	const nodes = [];
	switch (v.tab) {
		case "now":
			for (const row of pane.now) nodes.push(h(Text, toned(row.tone), `${"  ".repeat(row.depth)}${row.text}`));
			break;
		case "plan":
			for (const step of pane.plan) {
				const { mark, ...style } = STEP_MARKS[step.status];
				nodes.push(h(Text, style, `${mark} ${step.text}`));
			}
			break;
		case "fuel":
			for (const row of pane.fuel) {
				const bar = row.percent === void 0 ? "" : `${barCells(row.percent, 100)} `;
				nodes.push(h(Text, {}, `${row.label}  ${bar}${row.text}`));
			}
			break;
		case "attention": nodes.push(...attention(t, v, pane));
	}
	const drawn = nodes.filter((n) => n !== null && n !== void 0);
	return drawn.length > 0 ? drawn : line(EMPTY_KEYS[v.tab], { dimColor: true });
}
/** The pane: a row of tab buttons, then the chosen tab. */
function drawPane(t, v) {
	const { Box, Button } = t;
	const tabs = TABS.map((tab) => h(Button, {
		key: `tab-${tab}`,
		label: bandText(v.lang, TAB_KEYS[tab]),
		...tab === v.tab ? { variant: "primary" } : { dimColor: true },
		onPress: () => v.onTab(tab)
	}));
	return h(Box, {
		flexDirection: "column",
		rowGap: 1
	}, h(Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: 1
	}, ...tabs), h(Box, { flexDirection: "column" }, ...tabContent(t, v)));
}

// plugin/src/guard.ts
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v, min, max) => typeof v === "string" && v.length >= min && v.length <= max;
const isCount = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const optional = (v, check) => v === void 0 || check(v);
const listOf = (v, max, check) => Array.isArray(v) && v.length <= max && v.every(check);
const TONES = [
	"info",
	"work",
	"wait",
	"good",
	"bad",
	"risk"
];
const STATES = [
	"working",
	"waiting",
	"done",
	"failed"
];
const STEP_STATUSES = [
	"pending",
	"active",
	"done",
	"skipped",
	"blocked"
];
/** `MOD_PANE_LINES * 2`: the Now tab's lines and its subagents. */
const NOW_MAX = 16;
const isTone = (v) => typeof v === "string" && TONES.includes(v);
function isProgress(v) {
	return isObj(v) && isCount(v.done) && typeof v.total === "number" && Number.isSafeInteger(v.total) && v.total > 0 && optional(v.remaining, (r) => isText(r, 0, 80));
}
function isBand(v) {
	return isObj(v) && isText(v.version, 1, Number.POSITIVE_INFINITY) && (v.lang === "tr" || v.lang === "en") && typeof v.known === "boolean" && typeof v.state === "string" && STATES.includes(v.state) && isText(v.sentence, 1, 400) && isTone(v.tone) && optional(v.phase, (p) => isText(p, 0, 80)) && optional(v.progress, isProgress) && optional(v.limit, (l) => isObj(l) && isNumber(l.percent) && l.percent >= 0 && isText(l.text, 1, 80)) && isCount(v.alerts) && typeof v.urgent === "boolean" && isCount(v.tasks) && optional(v.projectId, (p) => isText(p, 1, Number.POSITIVE_INFINITY));
}
function isPane(v) {
	return isObj(v) && listOf(v.now, NOW_MAX, (l) => isObj(l) && isText(l.text, 1, 400) && isTone(l.tone) && typeof l.depth === "number" && Number.isSafeInteger(l.depth) && l.depth >= 0 && l.depth <= 3) && listOf(v.plan, 60, (s) => isObj(s) && isText(s.text, 1, 400) && typeof s.status === "string" && STEP_STATUSES.includes(s.status)) && listOf(v.fuel, 10, (f) => isObj(f) && isText(f.label, 1, 80) && optional(f.percent, (p) => isNumber(p) && p >= 0) && isText(f.text, 1, 120)) && listOf(v.alerts, 20, (a) => isObj(a) && isText(a.text, 1, 400) && isTone(a.tone)) && listOf(v.tasks, 50, (t) => isObj(t) && isText(t.id, 1, Number.POSITIVE_INFINITY) && isText(t.text, 1, 400) && isText(t.prompt, 1, 8e3));
}
/** Whether a parsed answer is a `ModTickReply`: the band's summary and, when asked for, the pane. */
function isModTickReply(v) {
	return isObj(v) && isBand(v.band) && optional(v.pane, isPane);
}
/** The longest label for "go on" and "cancel". */
const LABEL_MAX = 40;
function isGuardMatch(v) {
	return isObj(v) && typeof v.rule === "string" && MOD_GUARD_RULES.includes(v.rule) && (v.level === "ask" || v.level === "stop") && isText(v.text, 1, 1e3) && isText(v.proceed, 1, LABEL_MAX) && isText(v.cancel, 1, LABEL_MAX);
}
/** Whether a parsed answer is a `ModGuardReply`: no match, or the rule, its level, its text and the two labels. */
function isModGuardReply(v) {
	return isObj(v) && optional(v.match, isGuardMatch);
}

// plugin/src/usage.ts
const RATE_LIMITS_MAX = 8;
const KIND_MAX = 64;
const RESETS_AT_MAX = 64;
const PERCENT_USED_MAX = 1e3;
const isFiniteNumber = (v) => typeof v === "number" && Number.isFinite(v);
function usageBody(m) {
	const { context } = m;
	if (typeof context?.window !== "number" || !Number.isSafeInteger(context.window) || context.window <= 0) return;
	const ctx = { window: context.window };
	if (typeof context.tokens === "number" && Number.isSafeInteger(context.tokens) && context.tokens >= 0) ctx.tokens = context.tokens;
	if (isFiniteNumber(context.percent) && context.percent >= 0 && context.percent <= 100) ctx.percent = context.percent;
	const rateLimits = [];
	for (const r of Array.isArray(m.rateLimits) ? m.rateLimits : []) {
		if (rateLimits.length >= RATE_LIMITS_MAX) break;
		if (typeof r?.kind !== "string" || r.kind.length < 1 || r.kind.length > KIND_MAX) continue;
		if (!isFiniteNumber(r.percentUsed) || r.percentUsed < 0 || r.percentUsed > PERCENT_USED_MAX) continue;
		const one = {
			kind: r.kind,
			percentUsed: r.percentUsed
		};
		if (typeof r.resetsAt === "string" && r.resetsAt.length <= RESETS_AT_MAX) one.resetsAt = r.resetsAt;
		rateLimits.push(one);
	}
	const usage = {
		context: ctx,
		rateLimits
	};
	if (isFiniteNumber(m.cost?.usd) && m.cost.usd >= 0) usage.cost = { usd: m.cost.usd };
	return usage;
}

// plugin/src/register.ts
/** The plugin's options as `userConfig` hands them; anything unusable falls back to the default. */
function readSettings(options) {
	const port = Number(options.port);
	return {
		port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : brand.defaultPort,
		token: typeof options.token === "string" ? options.token : "",
		autoDeliver: options.autoDeliver === true || options.autoDeliver === "true",
		openOnUrgent: !(options.openOnUrgent === false || options.openOnUrgent === "false")
	};
}
const register = (on, options) => {
	const settings = readSettings(options);
	const base = `http://127.0.0.1:${settings.port}`;
	const headers = {
		Authorization: `Bearer ${settings.token}`,
		"content-type": "application/json"
	};
	let status = "waiting";
	let band;
	let pane;
	let lang = "tr";
	let toolCalls = 0;
	/** Whether someone can be asked: false in a `-p` run, where a rule that asks lets the call go on. */
	let interactive = true;
	let tab = "now";
	let viewport;
	/** Tasks handed on in this activation; shown as sent until the engine's list drops them. */
	const sent = /* @__PURE__ */ new Set();
	/** Tasks whose `sent` call is out: a second press, or the next turn, does not ask again. */
	const sending = /* @__PURE__ */ new Set();
	/** The session the pane opened itself for, so an urgent alert opens it once per session. */
	let urgentFor;
	/** A turn ended with the agent idle and autoDeliver on: hand on the oldest task after the next tick. */
	let deliverWanted = false;
	let drawn = "";
	let inFlight = false;
	let wanted = false;
	let usage;
	let retry;
	let toolTimer;
	let starting;
	const snapshot = () => JSON.stringify([
		status,
		band,
		pane,
		tab,
		[...sent]
	]);
	function redraw($) {
		const now = snapshot();
		if (now === drawn) return;
		drawn = now;
		$.ui.invalidate("ui.render");
	}
	/**
	* A POST to the engine: its answer, or nothing when it fails or does not come within `wait`
	* (MOD_TICK_WAIT_MS unless given), whichever is first. A late answer is ignored.
	*/
	function post($, path, body, wait = MOD_TICK_WAIT_MS) {
		const init = body === void 0 ? {
			method: "POST",
			headers
		} : {
			method: "POST",
			headers,
			body
		};
		return new Promise((resolve) => {
			const timer = $.clock.after(wait, () => resolve(void 0));
			const settle = (r) => {
				timer.cancel();
				resolve(r);
			};
			try {
				$.http.fetch(`${base}${path}`, init).then(settle, () => settle(void 0));
			} catch {
				settle(void 0);
			}
		});
	}
	async function paneOpen($) {
		try {
			return (await $.ui.panes()).some((p) => p.id === "pane" && p.isPlaced);
		} catch {
			return false;
		}
	}
	async function tickOnce($, measured) {
		const body = {
			sessionId: await $.session.id(),
			cwd: await $.session.cwd(),
			version: "0.1.0"
		};
		if (await paneOpen($) || settings.autoDeliver && deliverWanted) body.pane = true;
		if (measured !== void 0) body.usage = measured;
		const answer = await post($, "/api/v1/mod/tick", JSON.stringify(body));
		if (answer === void 0) return { kind: "down" };
		if (answer.status === 401 || answer.status === 403) return { kind: "refused" };
		if (!answer.ok) return { kind: "down" };
		let parsed;
		try {
			parsed = JSON.parse(answer.text);
		} catch {
			return { kind: "down" };
		}
		if (!isModTickReply(parsed)) return { kind: "down" };
		const reply = cleanReply(parsed);
		return reply.pane === void 0 ? {
			kind: "ok",
			band: reply.band
		} : {
			kind: "ok",
			band: reply.band,
			pane: reply.pane
		};
	}
	/**
	* Hands a task on: the engine first, then the agent. Only when the engine took the task for this
	* route (2xx) does its prompt, the text the pane showed, go to the session; a refusal (another
	* route sent it, or the person cancelled it) or no answer within MOD_TICK_WAIT_MS submits nothing
	* and frees the button for a later press. Never `asUser`.
	*/
	async function deliver($, task) {
		if (sent.has(task.id) || sending.has(task.id) || !sendable(task)) return;
		sending.add(task.id);
		const answer = await post($, `/api/v1/tasks/${encodeURIComponent(task.id)}/sent`, JSON.stringify({ via: "mod" }));
		sending.delete(task.id);
		if (answer?.ok && answer.status >= 200 && answer.status < 300) {
			sent.add(task.id);
			$.prompt.submit({ text: task.prompt }).catch(() => void 0);
		}
		redraw($);
		requestTick($);
	}
	function cancelTask($, task) {
		post($, `/api/v1/tasks/${encodeURIComponent(task.id)}/cancel`).then(() => requestTick($));
	}
	/** What the mod sends about a held call: the call alone, or nothing when the rules would have nothing to read. */
	function guardBody(sessionId, e) {
		if (sessionId.length < 1 || sessionId.length > 200) return void 0;
		const body = {
			sessionId,
			tool: e.tool,
			lang
		};
		if (e.tool === "Bash" || e.tool === "PowerShell") {
			if (typeof e.command !== "string" || e.command === "") return void 0;
			body.command = e.command.slice(0, MOD_GUARD_INPUT_MAX);
		} else {
			const file = e.file_path;
			if (typeof file !== "string" || file === "" || file.length > 4096) return void 0;
			body.filePath = file;
		}
		return body;
	}
	/**
	* The safety belt's question (decision 0031 item 9). `stop` refuses the call with the engine's
	* words; `ask` asks the person, and only their "go on" hands the call on, to Claude Code's own
	* permission flow. No answer within MOD_GUARD_WAIT_MS, a broken one, a dismissed question, a run
	* with no one to ask, or any error: undefined, and the call goes on unchanged. Handing a call on
	* is all "go on" means: the mod never allows one.
	*/
	async function hold($, e) {
		const body = guardBody(await $.session.id(), e);
		if (body === void 0) return void 0;
		const answer = await post($, MOD_GUARD_PATH, JSON.stringify(body), MOD_GUARD_WAIT_MS);
		if (answer === void 0 || answer.status !== 200) return void 0;
		let parsed;
		try {
			parsed = JSON.parse(answer.text);
		} catch {
			return;
		}
		if (!isModGuardReply(parsed) || parsed.match === void 0) return void 0;
		const text = cleanLine(parsed.match.text).trim();
		if (text === "") return void 0;
		if (parsed.match.level === "stop") return { deny: text };
		if (!interactive) return void 0;
		const proceed = cleanLine(parsed.match.proceed).trim();
		const cancel = cleanLine(parsed.match.cancel).trim();
		if (proceed === "" || cancel === "" || proceed === cancel) return void 0;
		let chosen;
		try {
			chosen = await $.ui.ask(text, [proceed, cancel]);
		} catch {
			return;
		}
		return chosen === proceed ? void 0 : { deny: text };
	}
	async function apply($, outcome) {
		status = "ok";
		band = outcome.band;
		if (outcome.pane !== void 0) pane = outcome.pane;
		if (pane !== void 0) {
			const listed = new Set(pane.tasks.map((t) => t.id));
			for (const id of sent) if (!listed.has(id)) sent.delete(id);
		}
		if (band.lang !== lang) {
			lang = band.lang;
			$.store.set(LANG_KEY, lang).catch(() => void 0);
		}
		redraw($);
		if (settings.openOnUrgent && band.urgent && viewport?.isFullscreen === true) {
			const session = await $.session.id();
			if (urgentFor !== session) {
				urgentFor = session;
				$.ui.open({
					id: PANE,
					title: bandText(lang, "band.pane.title")
				}).then(() => requestTick($));
			}
		}
		if (deliverWanted && outcome.pane !== void 0) {
			deliverWanted = false;
			const oldest = outcome.pane.tasks.find((t) => !sent.has(t.id) && !sending.has(t.id) && sendable(t));
			if (settings.autoDeliver && oldest !== void 0) deliver($, oldest);
		}
	}
	function fail($, kind, measured) {
		status = kind;
		if (usage === void 0) usage = measured;
		wanted = true;
		retry = $.clock.after(MOD_RETRY_MS, () => {
			retry = void 0;
			requestTick($);
		});
		redraw($);
	}
	async function drain($) {
		inFlight = true;
		try {
			while (wanted && retry === void 0) {
				wanted = false;
				const measured = usage;
				usage = void 0;
				let outcome;
				try {
					outcome = await tickOnce($, measured);
				} catch {
					outcome = { kind: "down" };
				}
				if (outcome.kind === "ok") await apply($, outcome).catch(() => void 0);
				else fail($, outcome.kind, measured);
			}
		} finally {
			inFlight = false;
		}
	}
	/** Ask the engine for the band; a measurement given replaces one not yet sent. */
	function requestTick($, measured) {
		if (measured !== void 0) usage = measured;
		wanted = true;
		if (inFlight || retry !== void 0) return;
		drain($);
	}
	function ensureStarted($) {
		starting ??= (async () => {
			try {
				const stored = await $.store.get(LANG_KEY);
				if (stored === "tr" || stored === "en") lang = stored;
			} catch {}
			try {
				await $.command.register({
					name: brand.pluginName,
					description: bandText(lang, "band.command"),
					immediate: true
				});
			} catch {}
			$.clock.every(MOD_REFRESH_MS, () => {
				if (retry === void 0) requestTick($);
			});
			requestTick($);
		})().catch(() => void 0);
		return starting;
	}
	on("session.start", async ($, e, next) => {
		interactive = e.isInteractive !== false;
		if (starting !== void 0) {
			toolCalls = 0;
			requestTick($);
		}
		await ensureStarted($);
		return next(e);
	}).catch((_$, e, next) => next(e));
	on("session.measure", ($, e, next) => {
		ensureStarted($);
		requestTick($, usageBody(e));
		return next(e);
	}).catch((_$, e, next) => next(e));
	on("turn.complete", ($, e, next) => {
		ensureStarted($);
		if (settings.autoDeliver && e.agentId === void 0 && e.reason === "answer") deliverWanted = true;
		requestTick($);
		return next(e);
	}).catch((_$, e, next) => next(e));
	on("classic.Notification", ($, e, next) => {
		ensureStarted($);
		requestTick($);
		return next(e);
	}).catch((_$, e, next) => next(e));
	on("tool.call", async ($, e, next) => {
		toolCalls += 1;
		if (toolTimer === void 0) toolTimer = $.clock.after(TOOL_TICK_MS, () => {
			toolTimer = void 0;
			if (status !== "ok") $.ui.invalidate("ui.render");
			requestTick($);
		});
		if (MOD_GUARD_TOOLS.includes(e.tool)) {
			const held = await hold($, e).catch(() => void 0);
			if (held !== void 0) return held;
		}
		return next(e);
	}).catch((_$, e, next) => next(e));
	on("ui.render", { component: "AbovePrompt" }, ($, e, next) => {
		if (e.component !== "AbovePrompt" || e.props.hasSurvey) return next(e);
		if (e.viewport !== void 0) viewport = e.viewport;
		const parts = layoutBand(status === "ok" && band !== void 0 ? {
			kind: "summary",
			summary: band,
			pluginVersion: "0.1.0"
		} : {
			kind: "fallback",
			reason: status === "ok" ? "waiting" : status,
			lang,
			toolCalls
		}, {
			columns: e.props.bodyColumns,
			port: settings.port
		});
		return drawBand($.ui.resolve(e), parts);
	}).catch((_$, e, next) => next(e));
	on("ui.render", {
		component: "Pane",
		requestId: PANE
	}, ($, e, next) => {
		if (e.component !== "Pane") return next(e);
		if (status === "ok" && pane === void 0) requestTick($);
		return drawPane($.ui.resolve(e), {
			status,
			pane,
			lang,
			tab,
			sent,
			onTab: (chosen) => {
				tab = chosen;
				redraw($);
			},
			onSend: (task) => {
				deliver($, task);
			},
			onCancel: (task) => cancelTask($, task)
		});
	}).catch((_$, e, next) => next(e));
	on("command.run", { command: brand.pluginName }, async ($, e, next) => {
		if (e.command !== brand.pluginName) return next(e);
		await $.ui.open({
			id: PANE,
			title: bandText(lang, "band.pane.title")
		});
		requestTick($);
		return {
			text: bandText(lang, "band.paneOpened"),
			isTextDisplayOnly: true
		};
	}).catch((_$, e, next) => next(e));
};

export { register };
