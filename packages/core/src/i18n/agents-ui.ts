// The Workshop's words for A12.7 (docs/16 §1, decision 0032 annex 12): each agent's badge, the table of
// what each agent gives on the Connection page, the "this agent does not give it" lines, and the setup
// of the other agents through the same shown-then-approved plan. Keys `ui.agent.*`, `ui.cap.*` and a
// few `ui.fuel.*` and `ui.setup.*`. The product name is never written here (use {app}); an agent's name
// is {agent}, given by the page as its maker writes it.

export const agentsUiTr = {
  'ui.agent.tool': 'Bağlı araç',
  'ui.agent.missing': '{agent} oturumunda olmayanlar:',

  'ui.cap.title': 'Ajanlar ne veriyor',
  'ui.cap.why': 'Bir ajanın vermediği bilgi boş bırakılmaz; yerinde "vermiyor" yazar.',
  'ui.cap.what': 'Özellik',
  'ui.cap.hooks': 'Canlı olaylar',
  'ui.cap.usage': 'İstek başına kullanım',
  'ui.cap.limits': 'Sınır yüzdesi',
  'ui.cap.history': 'Geçmiş oturumlar',
  'ui.cap.mcp': 'Ajanla konuşma',
  'ui.cap.inSessionUi': 'Ajanın ekranında bant ve pano',
  'ui.cap.guard': 'Emniyet kemeri',
  'ui.cap.yes': 'Veriyor',
  'ui.cap.no': 'Vermiyor',
  'ui.cap.snapshot': 'Ara sıra',
  'ui.cap.historyDays': 'Son {days} gün',

  'ui.fuel.agentNoUsage': '{agent} kullanım bilgisi vermiyor',
  'ui.fuel.agentNoUsageYet': '{agent} henüz kullanım bilgisi göndermedi',
  'ui.fuel.agentNoLimits': '{agent} sınır yüzdesi vermiyor',
  'ui.fuel.noLimitsYet': '{agent} henüz sınır bilgisi göndermedi',

  'ui.setup.agentExplain':
    '{agent} ayarlarına canlı izleme girdileri eklenir; veri bu bilgisayarda kalır. Önce ne yazılacağı gösterilir; sen onaylamadan hiçbir şey yazılmaz, yedek alınır, tek adımda geri alınır.',
  'ui.setup.after': 'Yazma bitince senin yapacağın:',
  'ui.setup.afterBlocked': 'Elle yapmak istersen:',

  'ui.connection.agentLevel1.what':
    'Kancalar ve ajanın kendi kullanım kayıtları (bu bilgisayarda kalır): canlı akış, kullanım, uyarılar.',
  'ui.connection.agentNoEvent': 'Bağlandı, ama {agent} henüz olay göndermedi.',
} as const;

export const agentsUiEn: Record<keyof typeof agentsUiTr, string> = {
  'ui.agent.tool': 'Connected tool',
  'ui.agent.missing': 'Not available in {agent} sessions:',

  'ui.cap.title': 'What each agent gives',
  'ui.cap.why': 'What an agent does not give is not left empty; it says "not given" in its place.',
  'ui.cap.what': 'Feature',
  'ui.cap.hooks': 'Live events',
  'ui.cap.usage': 'Per-request usage',
  'ui.cap.limits': 'Limit percentage',
  'ui.cap.history': 'Past sessions',
  'ui.cap.mcp': 'Talking to the agent',
  'ui.cap.inSessionUi': "Band and pane in the agent's screen",
  'ui.cap.guard': 'Safety belt',
  'ui.cap.yes': 'Given',
  'ui.cap.no': 'Not given',
  'ui.cap.snapshot': 'Now and then',
  'ui.cap.historyDays': 'Last {days} days',

  'ui.fuel.agentNoUsage': '{agent} does not report usage',
  'ui.fuel.agentNoUsageYet': 'No usage from {agent} yet',
  'ui.fuel.agentNoLimits': '{agent} does not give a limit percentage',
  'ui.fuel.noLimitsYet': 'No limit data from {agent} yet',

  'ui.setup.agentExplain':
    'Live watching entries are added to the {agent} settings; the data stays on this computer. You first see what will be written; nothing is written before you approve, a backup is taken, and one step undoes it.',
  'ui.setup.after': 'Once it is written, do this yourself:',
  'ui.setup.afterBlocked': 'To do it by hand:',

  'ui.connection.agentLevel1.what':
    "Hooks and the agent's own usage records (they stay on this computer): live feed, usage, alerts.",
  'ui.connection.agentNoEvent': 'Connected, but {agent} has not sent an event yet.',
};
