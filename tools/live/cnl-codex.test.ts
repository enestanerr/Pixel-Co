// group: CNL-CODEX
// Live check with a real Codex CLI session (docs/16 §3, §6; decision 0032). Enes runs it on their own
// machine with `pnpm test:live CNL-CODEX` when Codex is installed; otherwise the gate reports it as not
// run. Setup through `setup --agent codex`, the hooks approved in Codex's /hooks window, the live feed,
// the usage and limits read from the session file, the badge in the Workshop, and the undo.
import { runAgentLive } from './agent-session.ts';

await runAgentLive({
  group: 'CNL-CODEX',
  agent: 'codex',
  name: 'Codex CLI',
  approve: "Codex'i açın; yeni kancaları onaylamanızı isterse /hooks penceresinde onaylayın ve Codex'i kapatın.",
  usageFrom: 'Codex kullanımı oturum dosyasının kuyruğundan okunur: dosya yazıldı mı',
  limits: true,
  editTool: 'apply_patch',
  profileCheck: true,
});
