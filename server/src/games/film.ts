import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { diff, statesOf, type FilmDeal, type FilmPlayer, type FilmState, type FilmStep, type MatchState, type Seat } from '@kammelhom/engine';
import { SEATS } from '../rooms/seats.js';
import type { RoomContext } from '../rooms/types.js';

/** A match while it is recorded. It moves to another server together with its table. */
export interface Film {
  /** The match it belongs to. */
  of: string;
  /** Account ids. The steps only say `p0`, `p1` and so on. */
  people: string[];
  /** The deals that are over, packed. */
  deals: string[];
  /** The number of the running deal, and its steps. */
  deal: number;
  steps: FilmStep[];
}
/** The database takes items of up to 400 KB. */
const MOST = 300_000;

export const newFilm = (of = ''): Film => ({ of, people: [], deals: [], deal: 0, steps: [] });

const pack = (deal: FilmDeal): string =>
  brotliCompressSync(JSON.stringify(deal), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }).toString('base64');
export const unpack = (packed: string[]): FilmDeal[] =>
  packed.map((d) => JSON.parse(brotliDecompressSync(Buffer.from(d, 'base64')).toString()) as FilmDeal);

/** Names of people are left out: they may change, or have to go with the account. */
function playersOf(state: MatchState, film: Film): Record<Seat, FilmPlayer> {
  const player = (seat: Seat): FilmPlayer => {
    const { id, name, isBot, level, avatarUrl, voiceActor } = state.players[seat];
    if (isBot) return { seat, id: `c${seat}`, name, isBot, level, avatarUrl, voiceActor };
    if (!film.people.includes(id)) film.people.push(id);
    return { seat, id: `p${film.people.indexOf(id)}`, name: '', isBot, voiceActor };
  };
  return Object.fromEntries(SEATS.map((s) => [s, player(s)])) as Record<Seat, FilmPlayer>;
}

function stateOf({ state, trickReveal, film }: RoomContext): FilmState {
  const { phase, settings, scoreUs, scoreThem, winnerTeam, history, callouts, round } = state;
  const trick = trickReveal && {
    plays: trickReveal.plays,
    winnerSeat: trickReveal.winnerSeat,
    trickIndex: trickReveal.trickIndex,
    sweeping: trickReveal.sweeping,
    isLastTrick: trickReveal.isLastTrick,
  };
  const seen: FilmState = {
    ...{ phase, settings, scoreUs, scoreThem, winnerTeam, history, trick },
    players: playersOf(state, film),
    // The table keeps the last twelve. The new ones are at the end
    callouts: callouts.slice(-3),
    round: round && { ...round, deckRemaining: [], availableProjects: { 0: [], 1: [], 2: [], 3: [] } },
  };
  return JSON.parse(JSON.stringify(seen)) as FilmState;
}

/** The last recorded state, so the next step can say what changed. Not saved with the table. */
const latest = new WeakMap<Film, FilmState>();

function seal(film: Film): void {
  if (film.steps.length > 0) film.deals.push(pack(film.steps));
  film.steps = [];
  latest.delete(film);
}

/** Records what changed since the last time. `of`: the id of the match. */
export function record(ctx: RoomContext, of: string): void {
  if (!ctx.state.round) return;
  if (ctx.film.of !== of) ctx.film = newFilm(of);
  const { film } = ctx;
  const deal = ctx.state.round.dealNumber;
  if (deal !== film.deal) seal(film);
  film.deal = deal;
  const now = stateOf(ctx);
  const before = latest.get(film) ?? statesOf(film.steps).at(-1)?.state;
  const change = diff(before as never, now as never);
  latest.set(film, now);
  if (change) film.steps.push([Date.now() - ctx.startedAt, change]);
}

/** Everything that was recorded, or null if it is too much to keep. */
export function finishedFilm(film: Film): { people: string[]; deals: string[] } | null {
  const deals = film.steps.length > 0 ? [...film.deals, pack(film.steps)] : film.deals;
  return deals.length > 0 && deals.reduce((sum, d) => sum + d.length, 0) < MOST ? { people: [...film.people], deals } : null;
}
