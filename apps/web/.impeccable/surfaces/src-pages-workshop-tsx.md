---
version: 1
slug: "src-pages-workshop-tsx"
primary_target: "src/pages/workshop.tsx"
related_targets: []
---

## Scope

Atölye (`src/pages/workshop.tsx`), Operate mode. The live screen kept open on a second monitor while an agent works. Audience: the non-coder (Sade) and the developer (Uzman), equal. Job: at a glance, what the agent does, whether it waits for me, how much is left; one click to the evidence.

Approved comp (critique reference, code-led): `.impeccable/mocks/decision/pixel-tower-d2.png` (approved by Enes 2026-11-24). Character cast reference: `.impeccable/mocks/character/pixel-cast.png`.

## Direction contract

THESIS: The project is a pixel-art studio tower cut open: each layer of the code is a floor, the agent is a person who works on the floor it touches, rides the lift when it moves, and comes down to the lobby gate when it needs the person's permission. It refuses the category default of cards, a log and charts that make the person read.

OWN-WORLD: Deep ink-blue shell (rail, top line, right column) with warm off-white text and thin cool borders; the tower is hand-made pixel art on a strict grid, limited flat palette, warm interior light, sky and city behind. Pixel display face for headings and big numbers, clean sans for body. Amber only for attention; red only for a real failure. No glow, gradients or ornament.

STORY: The person sees the lit floor and the working figure and knows where the agent is and what kind of work it does; a figure at the gate with an amber bubble means "you are needed"; scaffolding on a floor means the engine found that part missing. They click a floor to open that layer on the map, a scaffold to open the finding, the gate to reach the terminal.

FIRST VIEWPORT: Left rail (standard nav, Sade/Uzman). Top line: agent's pixel portrait and the engine's now sentence. Centre (about 60% width): the tower, roof with crane and the Önizleme pavilion, one floor per present layer with a floor index (number + one word) at its left, lobby Güvenlik and basement Veritabanı, a glass lift in the middle. Right column: Bina rehberi (agent and helpers, each with portrait and sentence, the agent's floor), the 5-hour limit with its source tag and bar, time left with its range and source tag, the amber permission card with "Terminale git". Feed, progress and raw events sit below the fold, one click away.

FORM: User-pinned direction (pixel studio tower, cross-section, comp D2, chosen over the roll's Gar Panosu and four later rounds); not from my ordered list. seed:3af1688ecb2a1c13

SIGNATURE: The agent figure moves between floors by the lift when the hottest layer changes (stepped pixel motion, 4–8 fps), types at its floor while working, walks to the lobby gate on a permission wait; floors warm with the live heat. Motion stops under prefers-reduced-motion.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Data truth (no invented facts)

- Floors: map layers with items; order fixed. Lobby (Güvenlik) and roof always.
- Scaffold floor only where the engine says the part is missing: test layer absent and KR-T2 failing; docs layer absent and KR-B1 failing.
- Agent floor: hottest layer of the live heat (the most recent touch); the engine lists layers in map order, so the scene finds the maximum. No heat: the agent stays where it last was; never placed yet: it is not drawn and the guide says "yeri belli değil". The lobby means a permission wait and nothing else.
- Permission: the amber attention strip stays full width above the now line (it was already the assertive live region and the e2e contract); the guide repeats it as "güvenlikte, izin bekliyor" in amber.
- Helpers (subagents) stand with the agent as its team; the scene does not claim a floor per helper.
- Bubble icon: the engine's phase; state drives pose (working, waiting-permission, waiting-user, failed, silent, ended).

## Unresolved

- Light theme rendition of the shell (the tower keeps its own sky).
- Other screens adopt the shell; their own redesign follows the Atölye.
