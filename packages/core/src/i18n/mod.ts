// The engine's words for the band and the pane the mod draws (docs/13 §3–§5, decision 0029 item 19):
// the fuel rows and the subagent lines of `POST /api/v1/mod/tick`. The mod's own words (labels, the
// lines it draws without the engine) are in band.ts. The product name is never written here (use {app}).

export const modTr = {
  'mod.pane.subagent': '{actor}: {text}',
  'mod.fuel.context': '%{percent} dolu ({used} / {window} belirteç)',
  'mod.fuel.contextPct': '%{percent} dolu',
  'mod.fuel.contextTokens': '{used} / {window} belirteç',
  'mod.fuel.limit': '%{percent} kullanıldı',
  'mod.fuel.limitReset': '%{percent} kullanıldı · sıfırlanmaya {time}',
  'mod.fuel.limitRunsOut': '%{percent} kullanıldı · bu hızla dolar → ~{time}',
  'mod.fuel.window': '{kind} sınırı',
  'mod.fuel.window.spendLimit': 'Harcama sınırı',
} as const;

export const modEn: Record<keyof typeof modTr, string> = {
  'mod.pane.subagent': '{actor}: {text}',
  'mod.fuel.context': '{percent}% full ({used} / {window} tokens)',
  'mod.fuel.contextPct': '{percent}% full',
  'mod.fuel.contextTokens': '{used} / {window} tokens',
  'mod.fuel.limit': '{percent}% used',
  'mod.fuel.limitReset': '{percent}% used · resets in {time}',
  'mod.fuel.limitRunsOut': '{percent}% used · full at this pace → ~{time}',
  'mod.fuel.window': '{kind} limit',
  'mod.fuel.window.spendLimit': 'Spend limit',
};
