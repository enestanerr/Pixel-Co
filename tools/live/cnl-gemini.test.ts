// group: CNL-GEMINI
// Live check with a real Gemini CLI session (docs/16 §4, §6; decision 0032). Enes runs it on their own
// machine with `pnpm test:live CNL-GEMINI` when Gemini CLI is installed; otherwise the gate reports it
// as not run. Setup through `setup --agent gemini-cli` (hooks and the local telemetry block), the live
// feed, the usage of each request from telemetry, the Workshop saying Gemini gives no limit
// percentage, and the undo.
import { runAgentLive } from './agent-session.ts';

await runAgentLive({
  group: 'CNL-GEMINI',
  agent: 'gemini-cli',
  name: 'Gemini CLI',
  usageFrom: 'Gemini kullanımı telemetriden (gemini_cli.api_response) gelir: telemetri bloğu yazıldı mı',
  limits: false,
  editTool: 'write_file',
});
