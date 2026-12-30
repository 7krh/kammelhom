import { statesOf, type Callout, type FilmDeal, type FilmState, type SavedReplay } from '@kammelhom/engine';

/** One picture of the match. `until`: how long it stood, in milliseconds. */
export interface Frame { state: FilmState; deal: number; until: number }
export interface Moment { frame: number; kind: Callout['kind']; text: string }
export interface Reel {
  frames: Frame[];
  /** The first frame of each deal. */
  deals: number[];
  /** Frames where something happened: a bid, a card, a new deal, a result. */
  steps: number[];
  moments: Moment[];
}

const LONGEST_MS = 3000;
const RESULT_MS = 4500;
const MARKED: readonly Callout['kind'][] = ['double', 'project', 'baloot', 'sawa', 'kasho', 'qayd', 'kaboot'];
/** Longer than this is worth telling. */
export const THOUGHT_MS = 5000;

const whatHappened = ({ phase, round }: FilmState) =>
  [phase, round?.dealNumber, round?.bids.length, round?.doubleLevel, (round?.completedTricks.length ?? 0) * 4 + (round?.currentTrick.length ?? 0)].join();

export function reelOf(film: FilmDeal[], cast: SavedReplay['cast']): Reel {
  const reel: Reel = { frames: [], deals: [], steps: [], moments: [] };
  const heard = new Set<string>();
  let before = '';
  film.forEach((deal, d) => {
    reel.deals.push(reel.frames.length);
    const states = statesOf(deal);
    states.forEach(({ at, state }, i) => {
      const frame = reel.frames.length;
      const next = states[i + 1]?.at ?? film[d + 1]?.[0]?.[0] ?? at + RESULT_MS;
      const now = whatHappened(state);
      if (now !== before) reel.steps.push(frame);
      before = now;
      for (const c of state.callouts) {
        if (heard.has(c.id)) continue;
        heard.add(c.id);
        if (!c.emote && MARKED.includes(c.kind)) reel.moments.push({ frame, kind: c.kind, text: c.text });
      }
      reel.frames.push({ state: named(state, cast), deal: d, until: next - at });
    });
  });
  return reel;
}

/** People are only numbers in the film. */
function named(state: FilmState, cast: SavedReplay['cast']): FilmState {
  const players = Object.fromEntries(
    Object.entries(state.players).map(([seat, p]) => {
      const face = p.isBot ? undefined : cast[Number(p.id.slice(1))];
      return [seat, face ? { ...p, name: face.name, avatarUrl: face.avatarUrl } : p];
    })
  );
  return { ...state, players: players as unknown as FilmState['players'] };
}

/** Real time, but nobody watches others think for half a minute. */
export function waitAfter({ state, until }: Frame, speed: number): number {
  const isResult = state.phase === 'round_over' || state.phase === 'match_over' || state.phase === 'qayd_verdict';
  return Math.max(60, Math.min(until, isResult ? RESULT_MS : LONGEST_MS) / speed);
}

export const stepBefore = ({ steps }: Reel, frame: number): number => steps.filter((s) => s < frame).at(-1) ?? 0;
export const stepAfter = ({ steps, frames }: Reel, frame: number): number => steps.find((s) => s > frame) ?? frames.length - 1;
