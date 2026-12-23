import { afterEach, describe, expect, it } from 'vitest';
import { CHARACTERS, rankAt, stepAt } from '@kammelhom/engine';
import { opensAt, parseHours } from '../src/ranked/hours.js';
import { findTables, rangeAfter, type Waiting } from '../src/ranked/matchmaker.js';
import { advance, answer, emptyQueue, join, leave, QUEUE, started, viewFor, type QueueState } from '../src/ranked/queueState.js';
import { computerRating, isComputer } from '../src/ranked/computers.js';
import { afterMatch, newRating, noTally, pointsAt, pointsFor, softReset, type MatchNews, type Rating } from '../src/ranked/points.js';
import { rate, winChance, type Skill } from '../src/ranked/rating.js';
import { Seasons } from '../src/ranked/seasons.js';
import { seededRandom, simulateQueue, simulateRatings } from '../src/ranked/simulation.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const skill = (mu: number, sigma: number): Skill => ({ mu, sigma });

describe('rating', () => {
  const [a1, a2, b1, b2] = [skill(1000, 250), skill(1200, 120), skill(1100, 150), skill(1050, 120)];

  it('gives the worked example of the design', () => {
    expect(winChance([a1, a2], [b1, b2])).toBeCloseTo(0.517, 3);
    const after = (aWins: boolean) =>
      [
        rate(a1, a2, [b1, b2], aWins),
        rate(a2, a1, [b1, b2], aWins),
        rate(b1, b2, [a1, a2], !aWins),
        rate(b2, b1, [a1, a2], !aWins),
      ].map((s) => Number(s.mu.toFixed(1)));
    expect(after(true)).toEqual([1041.9, 1209.7, 1084.9, 1040.3]);
    expect(after(false)).toEqual([955.1, 1189.7, 1116.2, 1060.3]);
  });

  it('never punishes a win, never rewards a loss, and gets surer', () => {
    const random = seededRandom(3);
    const any = () => skill(random() * 3000 - 500, 40 + random() * 210);
    for (let i = 0; i < 2000; i++) {
      const [me, partner, x, y] = [any(), any(), any(), any()];
      expect(rate(me, partner, [x, y], true).mu).toBeGreaterThan(me.mu);
      expect(rate(me, partner, [x, y], false).mu).toBeLessThan(me.mu);
      expect(rate(me, partner, [x, y], true).sigma).toBeLessThan(me.sigma + 0.1);
      expect(winChance([me, partner], [x, y]) + winChance([x, y], [me, partner])).toBeCloseTo(1, 12);
    }
  });
});

describe('points', () => {
  const settled = (over: Partial<Rating> = {}): Rating => ({ ...newRating(), mu: 1000, sigma: 100, points: Math.round(pointsFor(1000)), games: 50, ...over });
  const play = (before: Rating, over: Partial<MatchNews> = {}, skill: Skill = before) => {
    const { after, parts } = afterMatch(before, { mu: skill.mu, sigma: skill.sigma }, { won: true, left: false, expected: 0.5, margin: 60, ...over }, 5);
    if (before.games >= 5) expect(parts.reduce((sum, p) => sum + p.points, 0)).toBe(after.points - before.points);
    return { after, change: after.points - before.points, parts: Object.fromEntries(parts.map((p) => [p.kind, p.points])) };
  };

  it('has eight ranks of three steps, and places in the last one', () => {
    expect([0, 299, 300, 1200, 2099, 2100, 5000].map(rankAt)).toEqual(['bronze', 'bronze', 'silver', 'emerald', 'elite', 'kammelhom', 'kammelhom']);
    expect([0, 100, 299, 300, 2100].map(stepAt)).toEqual([3, 2, 1, 3, null]);
  });

  it('gives more for beating stronger players, and for a big win', () => {
    const usual = play(settled()).change;
    expect(play(settled(), { expected: 0.35 }).change).toBeGreaterThan(usual + 4);
    expect(play(settled(), { expected: 0.65 }).change).toBeLessThan(usual - 4);
    expect(play(settled(), { margin: 140 }).change).toBeGreaterThan(play(settled(), { margin: 2 }).change);
    expect(play(settled(), { won: false, expected: 0.35 }).change).toBeGreaterThan(play(settled(), { won: false }).change);
  });

  it('counts how the cards were played a little, whoever won', () => {
    const tally = (lost: number, cards = 40) => ({ ...noTally(), play: [lost * cards, cards] as [number, number] });
    for (const won of [true, false]) {
      expect(play(settled(), { won, tally: tally(0.05) }).parts.quality).toBeGreaterThanOrEqual(2);
      expect(play(settled(), { won, tally: tally(3) }).parts.quality).toBe(-3);
      expect(play(settled(), { won, tally: tally(3, 10) }).parts.quality).toBeUndefined();
    }
  });

  it('climbs faster at first, from below the own skill, and on a streak', () => {
    const low = settled({ points: 300 });
    expect(play(low).change).toBeGreaterThan(play(settled()).change + 10);
    expect(play({ ...low, games: 5 }).parts.start).toBeGreaterThan(5);
    expect(play(settled({ points: 700, streak: 2 })).parts.streak).toBeGreaterThan(0);
    expect(play(settled({ points: 1400, streak: 5 })).parts.streak).toBeUndefined();
  });

  it('protects a rank from one loss only, and makes leaving expensive', () => {
    const edge = settled({ points: 905 });
    const once = play(edge, { won: false });
    expect(once.after).toMatchObject({ points: 900, shield: false, streak: -1 });
    expect(play(once.after, { won: false }).after.points).toBeLessThan(900);
    expect(play({ ...once.after, points: 925 }).after.shield).toBe(true);
    expect(play(edge, { won: false, left: true, margin: null, expected: 0.2 }).change).toBeLessThanOrEqual(-35);
    expect(play(settled({ mu: 700, points: 0 }), { won: false }).after.points).toBe(0);
  });

  it('never rewards a loss or punishes a win', () => {
    const random = seededRandom(8);
    for (let i = 0; i < 3000; i++) {
      const before = settled({
        mu: 300 + 1500 * random(), points: Math.round(2600 * random()), games: 5 + Math.floor(20 * random()), streak: Math.floor(12 * random()) - 6,
        shield: random() < 0.5,
      });
      const news = { expected: random(), margin: 200 * random(), left: random() < 0.2 };
      expect(play(before, { ...news, left: false }).change).toBeGreaterThan(0);
      expect(play(before, { ...news, won: false }).change).toBeLessThanOrEqual(0);
    }
  });

  it('lets the top rank fade after a week, but nothing below it', () => {
    const DAY = 86_400_000;
    const at = (points: number, days: number) => pointsAt({ points, lastAt: DAY }, DAY + days * DAY);
    expect([at(2300, 7), at(2300, 9), at(2300, 60), at(1900, 60)]).toEqual([2300, 2260, 2100, 1900]);
  });

  it('gives a rank after five matches, by results and play, and counts leaving as one of them', () => {
    const season = (won: boolean, lost: number, left = false) => {
      let r = newRating();
      for (let i = 0; i < 5; i++) {
        expect(r.points).toBe(0);
        const tally = { ...noTally(), play: [lost * 60, 60] as [number, number] };
        const isLeft = left && i === 0;
        r = play(r, { won: won && !isLeft, left: isLeft, tally }, rate(r, r, [r, r], won && !isLeft)).after;
      }
      expect(r.games).toBe(5);
      return r;
    };
    const usual = season(true, 0.8);
    expect(usual.points).toBeGreaterThan(600);
    expect(season(true, 0.2).points).toBeGreaterThan(usual.points + 100);
    expect(season(false, 0.2).points).toBeGreaterThan(season(false, 0.95).points + 200);
    expect(season(false, 0.95).points).toBeLessThan(450);
    expect(season(true, 0.05).points).toBeLessThan(1500);
    expect(season(true, 0.8, true)).toMatchObject({ wins: 4 });
    expect(season(true, 0.8, true).points).toBeLessThan(usual.points);
  });

  it('starts the next season from the skill, without a rank', () => {
    const last = settled({ mu: 1400, sigma: 75, points: 2000, wins: 30 });
    expect(softReset(last)).toEqual({ ...newRating(), mu: 1300, sigma: 125 });
  });

  it('starts computer players near the points of their level', () => {
    const points = CHARACTERS.map((c) => ({ level: c.level, points: computerRating(`bot:${c.id}`).points }));
    const usual = [1, 2, 3, 4, 5].map((level) => {
      const list = points.filter((p) => p.level === level).map((p) => p.points);
      return list.reduce((a, b) => a + b, 0) / list.length;
    });
    [180, 600, 1000, 1650, 2175].forEach((want, i) => expect(Math.abs(usual[i] - want)).toBeLessThan(50));
  });
});

describe('ranked hours', () => {
  const at = (riyadh: string) => Date.parse(`2026-12-22T${riyadh}:00+03:00`);

  it('opens in the evening of Riyadh, also past midnight', () => {
    const evening = parseHours('20-24');
    expect(opensAt(evening, at('19:59'))).toBe(at('20:00'));
    expect(opensAt(evening, at('20:00'))).toBeNull();
    expect(opensAt(evening, at('23:59'))).toBeNull();
    expect(opensAt(evening, at('00:00'))).toBe(at('20:00'));
    const late = parseHours('21-2');
    expect(opensAt(late, at('01:59'))).toBeNull();
    expect(opensAt(late, at('02:00'))).toBe(at('21:00'));
    expect(opensAt(parseHours('8-10'), at('11:00'))).toBe(at('08:00') + 86_400_000);
  });

  it('is always open without the setting, and refuses one it cannot read', () => {
    expect(opensAt(parseHours(''), Date.now())).toBeNull();
    for (const bad of ['evening', '20', '25-3', '5-5']) expect(() => parseHours(bad)).toThrow('RANKED_HOURS');
  });
});

const T0 = 1_800_000_000_000;
const waiting = (userId: string, mu: number, waitedSec = 0, partners: string[] = []): Waiting => ({
  userId, mu, sigma: 100, partners, since: T0 - waitedSec * 1000,
});
const names = (four: Waiting[]) => four.map((p) => p.userId).sort().join('');

describe('matchmaker', () => {
  it('widens the range step by step', () => {
    expect([0, 14, 15, 60, 149, 150].map((s) => rangeAfter(s * 1000))).toEqual([100, 100, 150, 300, 550, Infinity]);
  });

  it('waits rather than make a table that is too far apart, but not for ever', () => {
    const far = (sec: number) => [waiting('a', 1000, sec), waiting('b', 1000), waiting('c', 1000), waiting('d', 1250)];
    expect(findTables(far(0), T0, Math.random)).toEqual([]);
    expect(findTables(far(45), T0, Math.random)).toHaveLength(1);
  });

  it('splits the four fairly, and avoids recent partners', () => {
    const [table] = findTables([waiting('a', 1100), waiting('b', 1090), waiting('c', 1010), waiting('d', 1000)], T0, () => 0);
    const partnerOfA = table[(table.findIndex((p) => p.userId === 'a') + 2) % 4].userId;
    expect(partnerOfA).toBe('d');
    const met = [waiting('a', 1000, 0, ['b']), waiting('b', 1000), waiting('c', 1000), waiting('d', 1000, 0, ['c'])];
    const [again] = findTables(met, T0, () => 0);
    expect(again[(again.findIndex((p) => p.userId === 'a') + 2) % 4].userId).not.toBe('b');
  });

  it('refuses a one-sided table until the wait gets long', () => {
    // However they are split, one side is the clear favourite
    const uneven = (sec: number) => [waiting('a', 1800, sec), waiting('b', 1000, sec), waiting('c', 1000, sec), waiting('d', 1000, sec)];
    const chance = winChance([skill(1800, 100), skill(1000, 100)], [skill(1000, 100), skill(1000, 100)]);
    expect(chance).toBeGreaterThan(0.7);
    expect(findTables(uneven(200), T0, Math.random)).toEqual([]);
    const lessUneven = (sec: number) => uneven(sec).map((p) => ({ ...p, mu: p.mu === 1800 ? 1350 : p.mu }));
    expect(findTables(lessUneven(80), T0, Math.random)).toEqual([]);
    expect(findTables(lessUneven(100), T0, Math.random)).toHaveLength(1);
  });

  it('serves the longest wait first and uses nobody twice', () => {
    const many = Array.from({ length: 11 }, (_, i) => waiting(String.fromCharCode(97 + i), 1000 + i, i));
    const tables = findTables(many, T0, seededRandom(1));
    expect(tables).toHaveLength(2);
    expect(new Set(tables.flat()).size).toBe(8);
    expect(names(tables[0])).toContain('k');
  });
});

describe('queue', () => {
  const { fillMs } = QUEUE;
  afterEach(() => void (QUEUE.fillMs = fillMs));
  const none = new Set<string>();
  const four = ['a', 'b', 'c', 'd'];
  const queued = (): QueueState => {
    const q = emptyQueue();
    four.forEach((id, i) => join(q, { ...waiting(id, 1000, 10 + i), seenAt: T0 }));
    return q;
  };
  const offered = () => {
    const q = queued();
    advance(q, T0, none, true);
    expect(q).toMatchObject({ waiting: [], offers: [{ accepted: [] }] });
    return { q, id: q.offers[0].id };
  };
  const endings = (q: QueueState) => Object.fromEntries(q.notices.map((n) => [n.userId, n.data]));

  it('starts when all four accept, and tells nobody a name before', () => {
    const { q, id } = offered();
    expect(viewFor(q, 'a')).toEqual({
      status: { waitingSince: T0 - 10_000, searching: 4 },
      offer: { offerId: id, expiresAt: T0 + QUEUE.acceptMs, accepted: 0 },
    });
    for (const p of four) expect(answer(q, id, p, true, T0 + 1)).toBe('accepted');
    expect(answer(q, id, 'a', false, T0 + 2)).toBe('gone'); // too late to step back
    expect(started(q, id, 'ROOM', T0 + 3)).toBe(true);
    expect(started(q, id, 'ROOM', T0 + 3)).toBe(true); // another server, same moment
    expect(q.notices.map((n) => n.event)).toEqual(Array(4).fill('ranked:start'));
    expect(viewFor(q, 'a')).toEqual({ status: null, offer: null });
  });

  it('keeps the waiting time of the others when one declines', () => {
    const { q, id } = offered();
    answer(q, id, 'a', true, T0 + 1);
    expect(answer(q, id, 'b', false, T0 + 2)).toBe('declined');
    expect(q.waiting.map((p) => [p.userId, p.since]).sort()).toEqual([['a', T0 - 10_000], ['c', T0 - 12_000], ['d', T0 - 13_000]]);
    expect(endings(q)).toMatchObject({ a: { reason: 'other_declined', backInQueue: true }, b: { reason: 'declined', backInQueue: false } });
    expect(answer(q, id, 'c', true, T0 + 3)).toBe('gone');
  });

  it('treats silence and leaving as declining', () => {
    QUEUE.fillMs = Infinity;
    const { q, id } = offered();
    for (const p of ['a', 'b', 'c']) answer(q, id, p, true, T0 + 1);
    expect(advance(q, T0 + QUEUE.acceptMs - 1, none, true)).toEqual([]);
    expect(advance(q, T0 + QUEUE.acceptMs, none, true)).toEqual(['d']);
    expect(q.waiting).toHaveLength(3);
    const other = offered();
    expect(leave(other.q, 'c', T0 + 1)).toBe(true);
    expect(leave(queued(), 'c', T0 + 1)).toBe(false);
  });

  it('gives an accepted match back to the queue if no server starts it', () => {
    const { q, id } = offered();
    for (const p of four) answer(q, id, p, true, T0 + 1);
    advance(q, T0 + QUEUE.acceptMs + QUEUE.startWithinMs, none, false);
    expect(q.offers).toHaveLength(1);
    expect(advance(q, T0 + QUEUE.acceptMs + QUEUE.startWithinMs + 1, none, false)).toEqual([]);
    expect(started(q, id, 'ROOM', T0 + 40_000)).toBe(false);
  });

  it('has one entry per account, and drops it 20 seconds after the connection', () => {
    QUEUE.fillMs = Infinity;
    const q = emptyQueue();
    join(q, { ...waiting('a', 1000, 5), seenAt: T0 });
    join(q, { ...waiting('a', 1000, 0), seenAt: T0 + 1000 });
    join(q, { ...waiting('b', 1000, 0), seenAt: T0 });
    expect(q.waiting).toMatchObject([{ since: T0 - 5_000, seenAt: T0 + 1000 }, {}]);
    advance(q, T0 + 19_000, new Set(['a']), true);
    expect(q.waiting).toHaveLength(2);
    advance(q, T0 + 20_000, new Set(['a']), true);
    expect(q.waiting.map((p) => p.userId)).toEqual(['a']);
  });

  it('fills a table with computer players after 15 seconds, and they always accept', () => {
    const q = emptyQueue();
    join(q, { ...waiting('a', 1000, 0), seenAt: T0 });
    advance(q, T0 + QUEUE.fillMs - 1, new Set(['a']), true);
    expect(q.offers).toEqual([]);
    join(q, { ...waiting('b', 1050, -20), seenAt: T0 + 20_000 });
    advance(q, T0 + QUEUE.fillMs, new Set(['a', 'b']), true);
    const [{ id, players, accepted }] = q.offers;
    expect(players.filter((p) => !isComputer(p.userId)).map((p) => p.userId).sort()).toEqual(['a', 'b']);
    expect(new Set(players.map((p) => p.userId)).size).toBe(4);
    expect(accepted).toHaveLength(2);
    expect(viewFor(q, 'a')).toMatchObject({ status: { searching: 2 }, offer: { accepted: 2 } });
    const chance = winChance([players[0], players[2]], [players[1], players[3]]);
    expect(Math.abs(chance - 0.5)).toBeLessThan(0.1);
    answer(q, id, 'a', false, T0 + QUEUE.fillMs + 1);
    expect(q.waiting.map((p) => p.userId)).toEqual(['b']);
    expect(q.notices.map((n) => n.userId).sort()).toEqual(['a', 'b']);
  });

  it('fills the table of a less patient player sooner', () => {
    const q = emptyQueue();
    join(q, { ...waiting('a', 1000, 0), seenAt: T0, patience: 1 / 3 });
    advance(q, T0 + 4_900, new Set(['a']), true);
    expect(q.offers).toEqual([]);
    advance(q, T0 + 5_100, new Set(['a']), true);
    expect(q.offers).toHaveLength(1);
  });

  it('gives the seats to everyone who waits before computer players, whatever their strength', () => {
    const table = (...mus: number[]) => {
      const q = emptyQueue();
      mus.forEach((mu, i) => join(q, { ...waiting(`p${i}`, mu, 0), since: T0 + i, seenAt: T0 }));
      const here = new Set(mus.map((_, i) => `p${i}`));
      advance(q, T0 + 15_000, here, true);
      advance(q, T0 + QUEUE.fillMs, here, true);
      expect(q.offers).toHaveLength(1);
      return { left: q.waiting.map((p) => p.userId), people: q.offers[0].players.filter((p) => !isComputer(p.userId)).map((p) => p.userId).sort() };
    };
    expect(table(1000, 2400)).toEqual({ people: ['p0', 'p1'], left: [] });
    expect(table(1000, 2400, 1900, 100)).toEqual({ people: ['p0', 'p1', 'p2', 'p3'], left: [] });
    expect(table(1000, 2400, 1900, 100, 1500)).toEqual({ people: ['p0', 'p2', 'p3', 'p4'], left: ['p1'] });
  });

  it('sends everyone home when ranked closes', () => {
    const q = queued();
    advance(q, T0, none, false);
    expect(q.waiting).toEqual([]);
    expect(endings(q).a).toEqual({ reason: 'closed', backInQueue: false });
  });
});

describe('seasons', () => {
  const DAY = 86_400_000;

  it('starts by itself exactly once, even when many servers ask at the same moment', async () => {
    const db = new MemoryDb();
    const seen = await Promise.all(Array.from({ length: 20 }, (_, i) => new Seasons(db, 3).current(T0 + i)));
    const [first] = await new Seasons(db, 3).list();
    expect(await new Seasons(db, 3).list()).toHaveLength(1);
    expect(first).toMatchObject({ id: 0, test: true });
    expect(seen.filter(Boolean).every((s) => s!.id === 0)).toBe(true);

    const next = await Promise.all(Array.from({ length: 20 }, () => new Seasons(db, 3).current(first.endsAt)));
    expect(next.every((s) => s?.id === 1 && !s.test)).toBe(true);
    expect(await new Seasons(db, 3).list()).toHaveLength(2);
  });

  it('lets admins plan, but never two at once or a change to what already happened', async () => {
    const seasons = new Seasons(new MemoryDb(), 3);
    const plan = (name: string, from: number, to: number) =>
      seasons.create({ name, startsAt: T0 + from * DAY, endsAt: T0 + to * DAY, test: false }, T0);
    expect(await plan('one', 1, 30)).toMatchObject({ ok: true, season: { id: 0 } });
    expect(await seasons.current(T0)).toBeNull(); // the plan is waited for
    expect(await plan('overlaps', 29, 60)).toEqual({ ok: false, code: 'INVALID' });
    expect(await plan('backwards', 60, 50)).toEqual({ ok: false, code: 'INVALID' });
    expect(await plan('two', 30, 60)).toMatchObject({ ok: true, season: { id: 1 } });

    const during = T0 + 10 * DAY;
    expect(await seasons.change(0, { startsAt: T0 }, during)).toMatchObject({ ok: false });
    expect(await seasons.change(0, { test: true }, during)).toMatchObject({ ok: false });
    expect(await seasons.change(0, { endsAt: during - 1 }, during)).toMatchObject({ ok: false });
    expect(await seasons.change(0, { endsAt: T0 + 31 * DAY }, during)).toMatchObject({ ok: false }); // reaches into the next
    expect(await seasons.change(0, { name: 'رمضان', endsAt: T0 + 20 * DAY }, during)).toMatchObject({ ok: true, season: { name: 'رمضان' } });
    expect(await seasons.change(1, { startsAt: T0 + 25 * DAY }, during)).toMatchObject({ ok: true });
    expect(await seasons.change(0, { endsAt: T0 + 25 * DAY }, T0 + 21 * DAY)).toMatchObject({ ok: false }); // it is over
    expect(await seasons.change(7, { name: 'x' }, during)).toEqual({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('simulation', () => {
  it('stays within the limits of the design', () => {
    const queue = simulateQueue(20, 60, 1);
    expect(queue.gaveUp).toBeLessThan(0.1);
    expect(queue.favourite).toBeLessThan(0.58);
    const [after100] = simulateRatings(2000, 100, [100], 1);
    expect(after100.order).toBeGreaterThan(0.8);
    expect(after100.pointsOrder).toBeGreaterThan(0.8);
    expect(Math.abs(after100.drift)).toBeLessThan(50);
  });
});
