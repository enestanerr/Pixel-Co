// The workshop's building (decisions 0035 and 0038): the project as a cut-away building, one floor
// per layer, shown whole; the agent as a person on the floor it last touched, riding the lift between
// floors and going down to security when it asks for permission. The picture is drawn small, in art
// pixels, and scaled up to fit; floors are buttons that open the map. The same facts are in words
// beside it (guide.tsx), so the picture is not the only place they are said.
import type { LayerId, SessionSummary } from '@seyir/core';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n.ts';
import { href } from '../router.ts';
import { useUi } from '../store.ts';
import { AGENT, art, castOf } from './art.ts';
import { ART_SIZES } from './art-sizes.ts';
import { type CrewMember, FloorDialog, type OpenFloor } from './floor.tsx';
import {
  CAR_H,
  DESK_AT,
  fitBuilding,
  GATE_AT,
  HELPER_GAP,
  LIFT_W,
  PERSON_SCALE,
  ROOF_OVER,
  type Row,
  STREET_H,
  slotsOf,
  WING_W,
} from './layout.ts';
import { fxOf, type Goal, hopOf, place, settleAfter, stepWalker, type Walker, walkFrame } from './motion.ts';
import { BUBBLE_H, BubbleIcon, Cloud, Effect, Snore } from './pixel.tsx';
import { type ResidentPose, residentsOf } from './residents.ts';
import type { Bubble, Floor, Pose, Scene, Spot } from './scene-model.ts';
import { Speech } from './speech.tsx';

/** The open sky above the sky picture: its own top row's colour, so the two meet without a line. */
const SKY = '#39a8fc';
/** The deep earth below the earth picture: the style frame's own colour there (decision 0042). */
const EARTH = '#b54e3c';
/** Frames a second: a slow, stepped animation. */
const FPS = 8;
/** Art pixels per bubble pixel: the bubble is drawn at twice the people's scale. */
const BUBBLE_SIZE = 2;
/** How long each speaker holds the floor while the agent and its helpers take turns talking. */
const TURN_MS = 4000;
/** The bubbles a waiting agent shows: then it alone speaks, and its words stay. */
const WAITS: ReadonlySet<Bubble> = new Set(['permission', 'turn', 'error', 'quiet']);

/** Someone who can say what they are doing: where their head is, in art pixels, and their sentence. */
interface Speaker {
  id: string;
  x: number;
  head: number;
  text: string | undefined;
}

function usePrefersLessMotion(): boolean {
  const query = typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const [less, setLess] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = () => setLess(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query]);
  return less;
}

/** Calls `tick` FPS times a second while `on` and the page is shown; stops while it is hidden. */
function useTicker(on: boolean, tick: () => void): void {
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer === undefined && document.visibilityState === 'visible') {
        timer = setInterval(() => latest.current(), 1000 / FPS);
      }
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [on]);
}

/**
 * The spot the agent is drawn at: the scene's, held 1.5 s before a move between floors so a quick
 * look at another layer does not send it up and down. The lobby (a permission wait) is at once, and
 * so is leaving it once answered; with no spot (nothing warm) the agent is let go after the same
 * 1.5 s, so the picture and the guide never keep a place the scene no longer gives (motion.ts).
 */
export function useSettledSpot(spot: Spot | undefined): Spot | undefined {
  const [settled, setSettled] = useState(spot);
  useEffect(() => {
    const wait = settleAfter(spot, settled);
    if (wait === undefined) return;
    if (wait === 0) {
      setSettled(spot);
      return;
    }
    const timer = setTimeout(() => setSettled(spot), wait);
    return () => clearTimeout(timer);
  }, [spot, settled]);
  return settled;
}

/**
 * The cartoon motion a person is drawn with (decision 0039, styles.css `toon-*`): seated people bob
 * as they type, standing ones breathe, the one waiting at the gate fidgets; `land` adds the squash of
 * arriving. Stepped, and stopped when less motion is asked for.
 */
function toonOf(pose: Drawn, land = false): string {
  const still =
    pose === 'type'
      ? 'toon-type'
      : pose === 'stand' || pose === 'mug'
        ? 'toon-breathe'
        : pose === 'raise'
          ? 'toon-fidget'
          : pose === 'doze'
            ? 'toon-doze'
            : '';
  return still ? `toon ${land ? 'toon-land ' : ''}${still}` : '';
}

/** Every pose a person is drawn in: the scene's, the two steps of a walk, and the residents' two. */
type Drawn = Pose | 'walk1' | 'walk2' | ResidentPose;

function Sprite({
  person,
  pose,
  x,
  ground,
  facing = 1,
  lift = 0,
  toon = '',
  delay = 0,
  testId,
}: {
  person: string;
  pose: Drawn;
  x: number;
  ground: number;
  facing?: 1 | -1;
  lift?: number;
  toon?: string;
  delay?: number;
  testId?: string;
}) {
  const key = `people/${person}-${pose}`;
  const size = ART_SIZES[key];
  const src = art(key);
  if (!size || !src) return null;
  // People are processed at about twice the building's resolution and drawn smaller (layout.ts).
  const w = size.w * PERSON_SCALE;
  const h = size.h * PERSON_SCALE;
  return (
    <img
      src={src}
      alt=""
      width={w}
      height={h}
      className={`pixel-art pointer-events-none absolute ${toon}`}
      style={{
        left: x - w / 2,
        top: ground - h + 1 - lift,
        transform: facing < 0 ? 'scaleX(-1)' : undefined,
        animationDelay: delay ? `${delay}s` : undefined,
      }}
      data-testid={testId}
      data-pose={pose}
      data-art=""
    />
  );
}

function heightOf(person: string, pose: Drawn): number {
  return (ART_SIZES[`people/${person}-${pose}`]?.h ?? 76) * PERSON_SCALE;
}

interface FloorButtonProps {
  row: Row;
  floor: Floor | undefined;
  mark: string;
  name: string;
  label: string;
  lit: boolean;
  onOpen: (key: string) => void;
}

/** Where a floor leads on: security for the lobby, the missing criterion, or the map's layer. */
function floorTarget(row: Row, floor: Floor | undefined, projectId: string): Pick<OpenFloor, 'target' | 'targetKind'> {
  if (row.key === 'lobby')
    return { target: href({ page: 'map', projectId, lens: 'security' }), targetKind: 'security' };
  if (floor?.finding) return { target: href({ page: 'map', projectId, finding: floor.finding }), targetKind: 'gap' };
  return { target: href({ page: 'map', projectId, layer: row.key as LayerId }), targetKind: 'layer' };
}

/**
 * One floor: its picture, its sign, and the button that opens it (decision 0043). The button's name
 * starts with the sign as it reads ("6 Arayüz"); the rest (storey, files, who is there) follows for
 * screen readers only.
 */
const FloorButton = memo(function FloorButton({ row, floor, mark, name, label, lit, onOpen }: FloorButtonProps) {
  return (
    <button
      type="button"
      onClick={() => onOpen(row.key)}
      className="floor absolute block p-0 text-left"
      style={{ left: row.x, top: row.y, width: WING_W, height: row.h }}
      aria-haspopup="dialog"
      data-testid={`floor-${row.key}`}
      data-lit={lit ? 'true' : 'false'}
      data-scaffold={floor?.finding ? 'true' : undefined}
    >
      <img
        src={art(row.art)}
        alt=""
        width={WING_W}
        height={row.h}
        className="pixel-art block"
        style={row.flip ? { transform: 'scaleX(-1)' } : undefined}
        data-art=""
      />
      <span className="floor-sign font-pixel">
        <span className="floor-mark">{mark}</span> <span className="floor-name">{name}</span>
      </span>
      <span className="sr-only">, {label}</span>
    </button>
  );
});

/** From this width the stage has a height of its own (styles.css); below it the page scrolls. */
const WIDE = '(width >= 80rem)';
/** On a narrow window the building takes the width and at most this share of the window's height. */
const NARROW_SHARE = 0.8;

interface BoxSize {
  w: number;
  h: number;
  dpr: number;
  stacked: boolean;
}

export function Building({
  projectId,
  scene,
  spot,
  state,
  sessionId,
}: {
  projectId: string;
  scene: Scene;
  spot: Spot | undefined;
  state: SessionSummary['state'] | undefined;
  /** The session whose trail a floor's window shows. */
  sessionId?: string;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const less = usePrefersLessMotion();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<BoxSize>({ w: 0, h: 0, dpr: 1, stacked: false });

  // The building is shown whole (decision 0038): on a wide window it fits the stage both ways; on a
  // narrow one it takes the width and most of the window's height, and the page scrolls past it.
  // Measured again whenever the box or the window changes size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const stacked = !window.matchMedia(WIDE).matches;
      const w = el.clientWidth;
      const h = stacked ? Math.round(window.innerHeight * NARROW_SHARE) : el.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      setSize((s) => (s.w === w && s.h === h && s.dpr === dpr && s.stacked === stacked ? s : { w, h, dpr, stacked }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  const { layout, scale } = useMemo(() => fitBuilding(scene, size.w, size.h, size.dpr), [scene, size]);
  const drawnW = layout.width * scale;
  const drawnH = layout.height * scale;
  // In the middle across and standing on the box's floor, on whole device pixels.
  const snap = (v: number) => Math.max(0, Math.round(v * size.dpr) / size.dpr);
  const left = snap((size.w - drawnW) / 2);
  const top = size.stacked ? 0 : snap(size.h - drawnH);

  // An agent with no floor yet (nothing touched since the page opened) is not drawn: the guide says
  // so. The lobby is only ever its place while it waits for permission.
  const agent = scene.agent;
  const goal: Goal | undefined = useMemo(() => {
    if (!agent || !spot) return undefined;
    const x = layout.at(spot, spot === 'lobby' ? GATE_AT : DESK_AT);
    return x === undefined ? undefined : { spot, x };
  }, [agent, spot, layout]);

  // The walker moves one step a frame; it starts at its goal, and with less motion asked for it is
  // simply there. When the building is laid out anew in the other shape, it is placed again.
  const track = useMemo(() => ({ groundOf: layout.groundOf, carX: layout.carX }), [layout]);
  const [walker, setWalker] = useState<Walker | undefined>(undefined);
  const shape = useRef(layout.wings);
  useEffect(() => {
    const reshaped = shape.current !== layout.wings;
    shape.current = layout.wings;
    if (!goal) setWalker(undefined);
    else setWalker((w) => (less || !w || reshaped ? place(goal, track) : w));
  }, [goal, track, less, layout.wings]);
  useTicker(!less && goal !== undefined, () => {
    if (goal) setWalker((w) => (w ? stepWalker(w, goal, track) : place(goal, track)));
  });
  // Arrivals, counted so their one-shot cartoon moves play again: the agent's squash when it stops
  // walking, the car's bounce when it reaches a floor.
  const lastMode = useRef<Walker['mode'] | undefined>(undefined);
  const [landings, setLandings] = useState(0);
  const [dings, setDings] = useState(0);
  const mode = walker?.mode;
  useEffect(() => {
    const before = lastMode.current;
    lastMode.current = mode;
    if (before === 'walk' && mode === 'still') setLandings((n) => n + 1);
    if (before === 'ride' && mode === 'walk') setDings((n) => n + 1);
  }, [mode]);

  const floorOf = useMemo(() => {
    const m = new Map<Spot, Floor>();
    for (const f of scene.floors) m.set(f.layer, f);
    if (scene.basement) m.set(scene.basement.layer, scene.basement);
    return m;
  }, [scene]);
  // A floor's number counts from the ground: the top floor's is the number of floors.
  const storeyOf = useMemo(() => {
    const m = new Map<Spot, number>();
    for (const [i, f] of scene.floors.entries()) m.set(f.layer, scene.floors.length - i);
    return m;
  }, [scene]);
  const warm = new Set<Spot>(scene.warm);
  const isBasement = (row: Row) => row.key === scene.basement?.layer && !storeyOf.has(row.key);

  const markOf = (row: Row): string =>
    row.key === 'lobby'
      ? t('ui.building.groundMark')
      : isBasement(row)
        ? t('ui.building.basementMark')
        : String(storeyOf.get(row.key) ?? '');
  const nameOf = (row: Row): string =>
    row.key === 'lobby' ? t('ui.building.lobby') : t(`ui.layer.${row.key as LayerId}`);
  const labelOf = (row: Row): string => {
    const floor = floorOf.get(row.key);
    const where =
      row.key === 'lobby'
        ? t('ui.building.ground')
        : isBasement(row)
          ? t('ui.building.basement')
          : t('ui.building.storey', { n: storeyOf.get(row.key) ?? 0 });
    // The sign already says the mark and the name; the rest is said after it.
    const parts = [where];
    if (floor?.finding) parts.push(t('ui.building.scaffold'));
    else if (floor) parts.push(t('ui.map.files', { count: new Intl.NumberFormat(lang).format(floor.files) }));
    if (walker && walker.spot === row.key && walker.mode === 'still') {
      parts.push(t(state === 'waiting-permission' ? 'ui.building.waits' : 'ui.building.here'));
    } else if (warm.has(row.key)) parts.push(t('ui.building.recent'));
    return parts.join(' · ');
  };

  const still = walker?.mode === 'still';
  const pose: Pose | 'walk1' | 'walk2' = !walker
    ? 'stand'
    : walker.mode === 'walk'
      ? `walk${walkFrame(walker.tick)}`
      : walker.mode === 'ride'
        ? 'stand'
        : (agent?.pose ?? 'stand');
  // At a desk people face it: on a mirrored floor, to the left.
  const faceOf = (s: Spot): 1 | -1 => (layout.away(s) === 1 ? -1 : 1);
  // Typing shows as a bob (styles.css `toon-type`); a walk hops.
  const hop = !less && walker ? hopOf(walker) : 0;
  const fx = less || !walker ? undefined : fxOf(agent?.bubble, walker.mode);
  const agentTop = walker ? walker.y - heightOf(AGENT, still ? (agent?.pose ?? 'stand') : 'stand') : 0;
  // Who speaks (decision 0043): once arrived, the agent and the helpers beside it take turns saying
  // what each is doing. A waiting agent speaks alone, and so does everyone when less motion is asked.
  const helperPose: Pose = agent?.pose === 'raise' ? 'stand' : (agent?.pose ?? 'stand');
  const talking = !!walker && still && !!agent && !(agent.bubble && WAITS.has(agent.bubble));
  const speakers: Speaker[] =
    walker && still && agent
      ? [
          { id: 'agent', x: walker.x, head: agentTop, text: agent.text },
          ...(talking && !less
            ? agent.helpers.map((h, i) => ({
                id: h.id,
                x: walker.x + layout.away(walker.spot) * HELPER_GAP * (i + 1),
                head: walker.y - heightOf(castOf(h.id), helperPose),
                text: h.text,
              }))
            : []),
        ]
      : [];
  const [turn, setTurn] = useState(0);
  const many = speakers.length > 1;
  useEffect(() => {
    if (!many) return;
    const id = setInterval(() => setTurn((n) => n + 1), TURN_MS);
    return () => clearInterval(id);
  }, [many]);
  const speaker = speakers[many ? turn % speakers.length : 0];
  // The floor opened in its window (decision 0043), and who works on it: the agent once it stands
  // there, with the helpers beside it.
  const [openKey, setOpenKey] = useState<string | undefined>(undefined);
  const openRow = openKey === undefined ? undefined : layout.rows.find((r) => r.key === openKey);
  const crewOf = (key: string): CrewMember[] =>
    walker && still && agent && walker.spot === key
      ? [
          { id: 'agent', person: AGENT, actor: t('ui.guide.main'), text: agent.text },
          ...agent.helpers.map((h) => ({ id: h.id, person: castOf(h.id), actor: h.actor, text: h.text })),
        ]
      : [];
  const opened: OpenFloor | undefined = openRow && {
    key: openRow.key,
    layer: openRow.key === 'lobby' ? undefined : (openRow.key as LayerId),
    artKey: openRow.art,
    flip: openRow.flip,
    height: openRow.h,
    mark: markOf(openRow),
    name: nameOf(openRow),
    label: labelOf(openRow),
    ...floorTarget(openRow, floorOf.get(openRow.key), projectId),
  };
  // With nobody riding, the car waits at the lobby.
  const carY = walker?.carY ?? layout.groundOf('lobby') ?? layout.liftBottom;
  // The sky, the street and the earth run the box's whole width; their tiles start at the building's
  // left edge so they meet it without a seam.
  const sky = ART_SIZES.sky ?? { w: 384, h: 62 };
  const road = ART_SIZES.street ?? { w: 300, h: STREET_H };
  const soil = ART_SIZES.earth ?? { w: 300, h: 44 };
  const tube = ART_SIZES.lift ?? { w: LIFT_W, h: 66 };
  const band = ART_SIZES['lift-band']?.h ?? 8;
  const roofH = ART_SIZES.roof?.h ?? 81;
  const street = top + layout.street * scale;

  return (
    <div
      ref={box}
      className="building-box relative overflow-hidden"
      style={size.stacked ? { height: Math.ceil(drawnH) } : undefined}
      data-testid="building"
      data-scale={scale}
      data-wings={layout.wings}
    >
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(${SKY} 0 ${street}px, ${EARTH} ${street}px 100%)` }}
        aria-hidden="true"
      />
      <div
        className="pixel-art absolute inset-x-0 bg-repeat-x"
        style={{
          top,
          height: sky.h * scale,
          backgroundImage: `url(${art('sky')})`,
          backgroundSize: `${sky.w * scale}px ${sky.h * scale}px`,
          backgroundPositionX: left,
        }}
        aria-hidden="true"
      />
      {/* Clouds drift across the sky behind the building; two more in the open sky above it, when
          the building leaves some. */}
      {!less && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <Cloud top={top + 6 * scale} size={scale} delay={-40} slow={false} />
          <Cloud top={top + 18 * scale} size={scale} delay={-150} slow />
          {top > 24 * scale && (
            <>
              <Cloud top={Math.round(top * 0.2)} size={scale} delay={-95} slow />
              <Cloud top={Math.round(top * 0.55)} size={scale} delay={-10} slow={false} />
            </>
          )}
        </div>
      )}
      <div
        className="pixel-art absolute inset-x-0 bg-repeat-x"
        style={{
          top: street,
          height: road.h * scale,
          backgroundImage: `url(${art('street')})`,
          backgroundSize: `${road.w * scale}px ${road.h * scale}px`,
          backgroundPositionX: left,
        }}
        aria-hidden="true"
      />
      {/* The earth's top layers and stones, cut from the same stretch of the frame as the street. */}
      <div
        className="pixel-art absolute inset-x-0 bg-repeat-x"
        style={{
          top: street + road.h * scale,
          height: soil.h * scale,
          backgroundImage: `url(${art('earth')})`,
          backgroundSize: `${soil.w * scale}px ${soil.h * scale}px`,
          backgroundPositionX: left,
        }}
        aria-hidden="true"
      />
      <section
        className="absolute origin-top-left"
        style={{ left, top, width: layout.width, height: layout.height, transform: `scale(${scale})` }}
        aria-label={t('ui.building.label')}
      >
        {/* Behind each wing its wall, showing where a floor's picture is lower than its neighbour's. */}
        {layout.roofs.map((r) => {
          const x = r.x + ROOF_OVER;
          const bottom = Math.max(...layout.rows.filter((row) => row.x === x).map((row) => row.y + row.h));
          return (
            <span
              key={`wall-${r.x}`}
              className="building-wall absolute"
              style={{ left: x, top: r.y + roofH, width: WING_W, height: Math.max(0, bottom - r.y - roofH) }}
              aria-hidden="true"
            />
          );
        })}
        {layout.roofs.map((r) => (
          <img
            key={`roof-${r.x}`}
            src={art('roof')}
            alt=""
            width={ART_SIZES.roof?.w}
            height={roofH}
            className="pixel-art absolute"
            style={{ left: r.x, top: r.y, transform: r.flip ? 'scaleX(-1)' : undefined }}
            data-art=""
          />
        ))}
        <ul className="absolute inset-0 m-0 list-none p-0" data-testid="building-floors">
          {layout.rows.map((row) => (
            <li key={row.key} className="contents">
              <FloorButton
                row={row}
                floor={floorOf.get(row.key)}
                mark={markOf(row)}
                name={nameOf(row)}
                label={labelOf(row)}
                lit={warm.has(row.key) || goal?.spot === row.key}
                onOpen={setOpenKey}
              />
            </li>
          ))}
        </ul>
        {/* The lift: the frame's glass tube between the wings (or on the tower's right), its band at
            each storey, the car on its cable. */}
        <div
          className="lift-shaft pixel-art absolute"
          style={{
            left: layout.liftX,
            top: layout.liftTop,
            width: LIFT_W,
            height: layout.liftBottom - layout.liftTop,
            backgroundImage: `url(${art('lift')})`,
            backgroundSize: `${LIFT_W}px ${tube.h}px`,
          }}
          aria-hidden="true"
        >
          {layout.stops.map((y) => (
            <span
              key={y}
              className="lift-line pixel-art"
              style={{ top: y - layout.liftTop - band / 2, height: band, backgroundImage: `url(${art('lift-band')})` }}
            />
          ))}
        </div>
        <span
          className="lift-cable absolute"
          style={{
            left: layout.carX,
            top: layout.liftTop,
            height: Math.max(0, carY - CAR_H + 1 - layout.liftTop),
          }}
          aria-hidden="true"
        />
        <span
          key={`car-${dings}`}
          className={`lift-car absolute${dings > 0 ? ' toon toon-ding' : ''}`}
          style={{ left: layout.liftX + 2, top: carY - CAR_H + 1, width: LIFT_W - 4, height: CAR_H }}
          aria-hidden="true"
          data-testid="building-car"
          data-moving={walker?.mode === 'ride' ? 'true' : undefined}
        />
        {/* The people who live on each floor (decision 0040): at the desk one types where the floor
            was worked on just now (the heat) and dozes where it is quiet; one more takes a coffee break. */}
        {layout.rows.flatMap((row, i) =>
          residentsOf(row.key, warm.has(row.key), goal?.spot === row.key).map((r) => {
            const x = layout.at(row.key, slotsOf(row.art)[r.slot === 'desk' ? 'desk' : 'rest']);
            if (x === undefined) return null;
            const facing = r.slot === 'desk' ? faceOf(row.key) : (-faceOf(row.key) as 1 | -1);
            return (
              <span key={`${row.key}-${r.slot}`} className="contents">
                <Sprite
                  person={r.person}
                  pose={r.pose}
                  x={x}
                  ground={row.ground}
                  facing={facing}
                  toon={toonOf(r.pose)}
                  delay={(i * 0.15) % 0.5}
                  testId={r.pose === 'type' ? `building-worker-${row.key}` : `building-resident-${row.key}`}
                />
                {r.pose === 'doze' && !less && (
                  <Snore x={x + facing * 4} y={row.ground - heightOf(r.person, 'doze') - 2} />
                )}
              </span>
            );
          }),
        )}
        {/* The helpers stand with the agent once it has arrived: the heat does not say where each one is. */}
        {walker &&
          still &&
          agent?.helpers.map((h, i) => (
            <Sprite
              key={h.id}
              person={castOf(h.id)}
              pose={agent.pose === 'raise' ? 'stand' : agent.pose}
              x={walker.x + layout.away(walker.spot) * HELPER_GAP * (i + 1)}
              ground={walker.y}
              facing={faceOf(walker.spot)}
              toon={toonOf(agent.pose === 'raise' ? 'stand' : agent.pose)}
              delay={0.2 + i * 0.15}
              testId="building-helper"
            />
          ))}
        {walker && (
          <Sprite
            key={`agent-${landings}`}
            person={AGENT}
            pose={pose}
            x={walker.x}
            ground={walker.y}
            facing={walker.mode === 'walk' ? walker.facing : faceOf(walker.spot)}
            lift={hop}
            toon={still ? toonOf(pose, landings > 0) : ''}
            testId="building-agent"
          />
        )}
        {walker && still && fx && <Effect key={fx} fx={fx} x={walker.x} y={agentTop} facing={faceOf(walker.spot)} />}
        {/* Without the engine's sentence the bubble shows the phase's picture alone. */}
        {walker && still && agent?.bubble && !agent.text && (
          <BubbleIcon
            key={agent.bubble}
            bubble={agent.bubble}
            size={BUBBLE_SIZE}
            x={walker.x - 2 * BUBBLE_SIZE}
            y={agentTop - BUBBLE_H * BUBBLE_SIZE + BUBBLE_SIZE}
            className={less ? '' : 'toon toon-pop'}
          />
        )}
      </section>
      {speaker?.text && (
        <Speech
          key={`${speaker.id}:${speaker.text}`}
          x={left + speaker.x * scale}
          y={top + (speaker.head - 2) * scale}
          text={speaker.text}
          bubble={speaker.id === 'agent' ? agent?.bubble : undefined}
          boxW={size.w}
          pop={!less}
          testId={speaker.id === 'agent' ? 'building-bubble' : 'building-helper-bubble'}
        />
      )}
      {opened && (
        <FloorDialog
          key={opened.key}
          floor={opened}
          crew={crewOf(opened.key)}
          projectId={projectId}
          sessionId={sessionId}
          live={state !== undefined && state !== 'ended'}
          onClose={() => setOpenKey(undefined)}
        />
      )}
    </div>
  );
}
