// The budget brake's words (docs/15 §3, decision 0031): the reason the prompt hook gives when a `stop`
// threshold is used up, and the names of what a threshold counts. U-12's own sentences are
// `ui.alert.budget.*` (ui.ts). Keys `budget.*`. The product name is never written here (use {app}).

export const budgetTr = {
  'budget.block':
    "{app}: bütçe eşiği doldu ({what}: {used} / {limit}). Bu istek ajana gitmedi. Sürdürmek için Atölye'nin dikkat şeridinde «Bu kez devam» de ya da sınırı yükselt; sonra isteği yeniden gönder.",
  'budget.kind.sessionTokens': 'bu oturumun belirteci',
  'budget.kind.dayCost': 'bugünkü tahmini tutar, liste fiyatıyla',
  'budget.kind.projectTokens': 'bu projenin belirteci',
  'budget.window.fiveHour': '5 saatlik sınır',
  'budget.window.week': 'haftalık sınır',
  'budget.pct': '%{n}',
} as const;

export const budgetEn: Record<keyof typeof budgetTr, string> = {
  'budget.block':
    "{app}: the budget threshold is reached ({used} of {limit}, {what}). This request did not reach the agent. To go on, choose “Continue this once” in the Workshop's attention strip or raise the limit, then send the request again.",
  'budget.kind.sessionTokens': "this session's tokens",
  'budget.kind.dayCost': "today's estimated amount at list price",
  'budget.kind.projectTokens': "this project's tokens",
  'budget.window.fiveHour': 'the 5-hour limit',
  'budget.window.week': 'the weekly limit',
  'budget.pct': '{n}%',
};
