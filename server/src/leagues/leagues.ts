import { randomBytes, randomInt } from 'node:crypto';
import {
  opponentTeam,
  teamOf,
  type League,
  type LeagueMatch,
  type LeagueRow,
  type LeagueRules,
  type NewLeague,
  type OnlineError,
  type OnlineFailure,
  type Seat,
  type Team,
} from '@kammelhom/engine';
import { profileKey, userPk, type Profile } from '../store/accounts.js';
import { inSeconds, update, type Db, type Item, type Key, type Write } from '../store/db.js';
import { SEATS } from '../rooms/seats.js';
import { LIMITS, parseEnd, parseName, parseNewLeague } from './parse.js';

export interface Player {
  id: string;
  name: string;
  avatarUrl?: string;
}

export type Answer<T = unknown> = (T & { ok: true }) | OnlineFailure;

interface LeagueItem extends Item, NewLeague {
  id: string;
  code: string;
  ownerId: string;
  members: number;
}

interface Member extends Item {
  /** What other players see instead of the account. */
  memberId: string;
  /** Gone once the account is deleted. */
  userId?: string;
  /** Empty once the account is deleted. */
  name: string;
  avatarUrl?: string;
  /** Those who left keep their results, so leaving and coming back does not wipe out losses. */
  status: 'in' | 'left' | 'removed' | 'deleted';
  joinedAt: number;
  points: number;
  played: number;
  wins: number;
  kaboots: number;
  /** When the points last changed. */
  reachedAt: number;
}

/** Holds no names and no accounts: they are looked up, so a deleted player disappears here too. */
interface MatchItem extends Item {
  endedAt: number;
  winners: [string, string];
  losers: [string, string];
  score: [number, number];
}

/** Every season with something about this player in it, also those they left. */
interface Memberships extends Item {
  leagues: Record<string, 'in' | 'out'>;
}

const leaguePk = (id: string) => `LEAGUE#${id}`;
const leagueKey = (id: string): Key => ({ pk: leaguePk(id), sk: 'LEAGUE' });
const memberKey = (id: string, userId: string): Key => ({ pk: leaguePk(id), sk: `MEMBER#${userId}` });
const codeKey = (code: string): Key => ({ pk: `LEAGUECODE#${code}`, sk: 'LEAGUECODE' });
const membershipsKey = (userId: string): Key => ({ pk: userPk(userId), sk: 'LEAGUES' });

/** Without 0 and O, 1, I and L. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
const newId = () => randomBytes(9).toString('base64url');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{12}$/.test(v);

const fail = (code: OnlineError): OnlineFailure => ({ ok: false, code });
const ttlFor = (endsAt: number) => inSeconds(endsAt + LIMITS.keptMs);

const statusOf = (l: LeagueItem, now = Date.now()): League['status'] =>
  now < l.startsAt ? 'upcoming' : now < l.endsAt ? 'active' : 'ended';

/** Points, then wins, then fewer matches, then who got there first. */
const compare = (a: Member, b: Member) =>
  b.points - a.points || b.wins - a.wins || a.played - b.played || a.reachedAt - b.reachedAt;

/** Tries again while `attempt` answers undefined, because someone else was faster. */
async function retry<T>(attempt: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 20; i++) {
    const result = await attempt();
    if (result !== undefined) return result;
    await new Promise((ok) => setTimeout(ok, Math.random() * 20 * (i + 1)));
  }
  throw new Error('leagues: too many writers');
}

/** Seasons players make for their friends. They never touch the ranked rating. */
export class Leagues {
  constructor(private db: Db) {}

  async create(player: Player, input: unknown): Promise<Answer<{ league: League }>> {
    const wanted = parseNewLeague(input);
    if (!wanted) return fail('INVALID');
    return retry(async () => {
      const { item, joined } = await this.memberships(player.id);
      if (joined.filter((l) => l.ownerId === player.id).length >= LIMITS.owned || this.isFull(item, joined)) {
        return fail('LIMIT');
      }
      const id = newId();
      const code = newCode();
      const ttl = ttlFor(wanted.endsAt);
      const league: LeagueItem = { ...leagueKey(id), ...wanted, id, code, ownerId: player.id, members: 1, ttl };
      const done = await this.db.write(
        { put: league, expect: 'new' },
        { put: { ...codeKey(code), leagueId: id, ttl } as Item, expect: 'new' },
        { put: this.newMember(league, player), expect: 'new' },
        this.setMembership(item, id, 'in')
      );
      return done ? { ok: true as const, league: this.view(league, player.id, player.name) } : undefined;
    });
  }

  async list(userId: string): Promise<{ ok: true; leagues: League[] }> {
    const { all, item } = await this.memberships(userId);
    const mine = all.filter((l) => item.leagues[l.id] === 'in').sort((a, b) => b.endsAt - a.endsAt);
    const owners = await Promise.all(mine.map((l) => this.db.get<Member>(memberKey(l.id, l.ownerId))));
    return { ok: true, leagues: mine.map((l, i) => this.view(l, userId, owners[i]?.name ?? '')) };
  }

  async get(userId: string, id: unknown): Promise<Answer<{ league: League; rows: LeagueRow[]; matches: LeagueMatch[] }>> {
    const league = await this.find(userId, id);
    if (!league) return fail('NOT_FOUND');
    const [members, { items: matches }] = await Promise.all([
      this.members(league.id),
      this.db.queryIndex<MatchItem>(leaguePk(league.id), { reverse: true, limit: LIMITS.lastMatches }),
    ]);

    const rows: LeagueRow[] = [];
    const shown = members
      .filter((m) => m.status === 'in' || m.status === 'deleted')
      .sort((a, b) => compare(a, b) || a.joinedAt - b.joinedAt);
    shown.forEach((m, i) => {
      const { memberId, name, avatarUrl, points, played, wins, kaboots } = m;
      const place = i > 0 && compare(shown[i - 1], m) === 0 ? rows[i - 1].place : i + 1;
      rows.push({ place, memberId, name, avatarUrl, points, played, wins, kaboots, me: m.userId === userId });
    });

    const names = new Map(members.map((m) => [m.memberId, m.name]));
    const named = (pair: [string, string]) => pair.map((m) => names.get(m) ?? '') as [string, string];
    const owner = members.find((m) => m.userId === league.ownerId);
    return {
      ok: true,
      league: this.view(league, userId, owner?.name ?? ''),
      rows,
      matches: matches.map(({ endedAt, winners, losers, score }) => ({
        endedAt,
        winners: named(winners),
        losers: named(losers),
        score,
      })),
    };
  }

  async join(player: Player, input: unknown): Promise<Answer<{ league: League }>> {
    const code = typeof input === 'string' ? input.slice(0, 40).toUpperCase().replace(/[\s-]/g, '') : '';
    if (!/^[A-Z0-9]{8}$/.test(code)) return fail('NOT_FOUND');
    return retry(async () => {
      const found = await this.db.get<Item & { leagueId: string }>(codeKey(code));
      const league = found && (await this.load(found.leagueId));
      if (!league) return fail('NOT_FOUND');
      const before = await this.db.get<Member>(memberKey(league.id, player.id));
      if (before?.status === 'in') return this.shown(league, player.id);
      // Otherwise the code would let them straight back in
      if (before?.status === 'removed') return fail('NOT_ALLOWED');
      if (statusOf(league) === 'ended') return fail('ENDED');
      if (league.members >= league.maxMembers) return fail('FULL');
      const { item, joined } = await this.memberships(player.id);
      if (this.isFull(item, joined, league.id)) return fail('LIMIT');

      const fresh = this.newMember(league, player);
      const { joinedAt, name, avatarUrl, ttl } = fresh;
      const member: Member = before ? { ...before, status: 'in', joinedAt, name, avatarUrl, ttl } : fresh;
      const now: LeagueItem = { ...league, members: league.members + 1 };
      const done = await this.db.write(
        { put: now, expect: league.v! },
        { put: member, expect: before?.v ?? 'new' },
        this.setMembership(item, league.id, 'in')
      );
      return done ? this.shown(now, player.id) : undefined;
    });
  }

  async change(userId: string, id: unknown, input: unknown): Promise<Answer<{ league: League }>> {
    const patch = (typeof input === 'object' && input !== null ? input : {}) as { name?: unknown; endsAt?: unknown };
    if (patch.name === undefined && patch.endsAt === undefined) return fail('INVALID');
    return retry(async () => {
      const league = await this.find(userId, id);
      if (!league) return fail('NOT_FOUND');
      if (league.ownerId !== userId) return fail('NOT_ALLOWED');

      const next = { ...league };
      if (patch.name !== undefined) {
        const name = parseName(patch.name);
        if (!name) return fail('INVALID');
        next.name = name;
      }
      if (patch.endsAt !== undefined) {
        if (statusOf(league) === 'ended') return fail('ENDED');
        const endsAt = parseEnd(patch.endsAt, league.startsAt);
        if (!endsAt) return fail('INVALID');
        next.endsAt = endsAt;
        next.ttl = ttlFor(endsAt);
        // Before the season itself: who joins in between changes its version, and this starts again
        for (const m of await this.members(league.id)) {
          await update<Member>(this.db, m, (now) => now && { ...now, ttl: next.ttl });
        }
      }
      const done = await this.db.write(
        { put: next, expect: league.v! },
        { put: { ...codeKey(league.code), leagueId: league.id, ttl: next.ttl } as Item }
      );
      return done ? this.shown(next, userId) : undefined;
    });
  }

  async delete(userId: string, id: unknown): Promise<Answer> {
    return retry(async () => {
      const league = await this.find(userId, id);
      if (!league) return fail('NOT_FOUND');
      if (league.ownerId !== userId) return fail('NOT_ALLOWED');
      return (await this.close(league)) ? { ok: true as const } : undefined;
    });
  }

  /** An owner who leaves hands the season to its longest member, and closes it if nobody is left. */
  async leave(userId: string, id: unknown): Promise<Answer> {
    return retry(async () => {
      const league = await this.find(userId, id);
      const member = league && (await this.db.get<Member>(memberKey(league.id, userId)));
      if (!league || member?.status !== 'in') return fail('NOT_FOUND');
      const next = await this.without(league, member);
      if (!next) return (await this.close(league)) ? { ok: true as const } : undefined;
      return (await this.takeOut(league, next, member, 'left')) ? { ok: true as const } : undefined;
    });
  }

  async removeMember(userId: string, id: unknown, memberId: string): Promise<Answer> {
    return retry(async () => {
      const league = await this.find(userId, id);
      if (!league) return fail('NOT_FOUND');
      if (league.ownerId !== userId) return fail('NOT_ALLOWED');
      const member = (await this.members(league.id)).find((m) => m.memberId === memberId && m.status === 'in');
      if (!member) return fail('NOT_FOUND');
      if (member.userId === userId) return fail('NOT_ALLOWED');
      const next = { ...league, members: league.members - 1 };
      return (await this.takeOut(league, next, member, 'removed')) ? { ok: true as const } : undefined;
    });
  }

  /** For a table about to start a match: null unless this player may play in this season now. */
  async forTable(leagueId: string, userId: string): Promise<{ name: string; rules: LeagueRules } | null> {
    const league = await this.find(userId, leagueId);
    return league && statusOf(league) === 'active' ? { name: league.name, rules: league.rules } : null;
  }

  /**
   * Counts a finished match, once per `tableId` however often it is called. A table that plays again needs
   * a new one. Who left or was removed during the match still gets its result, so leaving saves nobody.
   */
  async record(
    leagueId: string,
    tableId: string,
    players: Record<Seat, string>,
    winnerTeam: Team,
    score: { us: number; them: number },
    kaboots: { us: number; them: number }
  ): Promise<void> {
    if (new Set(SEATS.map((s) => players[s])).size < 4) return;
    const profiles = await Promise.all(SEATS.map((s) => this.db.get<Profile>(profileKey(players[s]))));
    const key: Key = { pk: leaguePk(leagueId), sk: `MATCH#${tableId}` };
    await retry(async () => {
      const now = Date.now();
      const [league, counted, ...members] = await Promise.all([
        this.load(leagueId),
        this.db.get(key),
        ...SEATS.map((s) => this.db.get<Member>(memberKey(leagueId, players[s]))),
      ]);
      if (!league || counted || now < league.startsAt || now > league.endsAt + LIMITS.graceMs) return true;
      if (!members.every((m) => m !== null)) return true;

      const writes = SEATS.map((seat): Write => {
        const m = members[seat]!;
        const team = teamOf(seat);
        const won = team === winnerTeam;
        const gained = (won ? league.points.win : league.points.loss) + kaboots[team] * league.points.kabootBonus;
        const put: Member = {
          ...m,
          name: profiles[seat]?.displayName ?? m.name,
          avatarUrl: profiles[seat] ? profiles[seat].avatarUrl : m.avatarUrl,
          points: m.points + gained,
          played: m.played + 1,
          wins: m.wins + (won ? 1 : 0),
          kaboots: m.kaboots + kaboots[team],
          reachedAt: gained ? now : m.reachedAt,
        };
        return { put, expect: m.v! };
      });
      const pair = (team: Team) =>
        SEATS.filter((s) => teamOf(s) === team).map((s) => members[s]!.memberId) as [string, string];
      const loser = opponentTeam(winnerTeam);
      const match: MatchItem = {
        ...key,
        gpk: key.pk,
        gsk: String(now).padStart(15, '0'),
        endedAt: now,
        winners: pair(winnerTeam),
        losers: pair(loser),
        score: [score[winnerTeam], score[loser]],
        // The end may still be moved, so matches are kept as long as any season could be
        ttl: ttlFor(league.startsAt + LIMITS.lengthMs.max),
      };
      return (await this.db.write({ put: match, expect: 'new' }, ...writes)) || undefined;
    });
  }

  /** Call this before the account's own items are deleted. Results stay, under no name. */
  async forgetUser(userId: string): Promise<void> {
    await retry(async () => {
      const item = await this.db.get<Memberships>(membershipsKey(userId));
      if (!item) return true;
      for (const id of Object.keys(item.leagues)) await this.forgetIn(id, userId);
      return (await this.db.write({ remove: item, expect: item.v! })) || undefined;
    });
  }

  /** Whether any season still holds something about this player. */
  async hasAny(userId: string): Promise<boolean> {
    return (await this.memberships(userId)).all.length > 0;
  }

  private forgetIn(id: string, userId: string): Promise<true> {
    return retry(async () => {
      const league = await this.load(id);
      const member = league && (await this.db.get<Member>(memberKey(id, userId)));
      if (!league || !member) return true;
      const isIn = member.status === 'in';
      const next = isIn ? await this.without(league, member) : league;
      if (!next) return (await this.close(league)) || undefined;

      const { userId: _account, avatarUrl: _avatar, ...rest } = member;
      const nobody: Member = { ...rest, sk: `MEMBER#deleted#${member.memberId}`, name: '', status: isIn ? 'deleted' : member.status };
      const writes: Write[] = [{ remove: member, expect: member.v! }];
      if (isIn) writes.push({ put: next, expect: league.v! });
      if (member.played) writes.push({ put: nobody, expect: 'new' });
      return (await this.db.write(...writes)) || undefined;
    });
  }

  private async load(id: unknown): Promise<LeagueItem | null> {
    return isId(id) ? this.db.get<LeagueItem>(leagueKey(id)) : null;
  }

  /** The season, if this player is in it. For everyone else it does not exist. */
  private async find(userId: string, id: unknown): Promise<LeagueItem | null> {
    if (!isId(id)) return null;
    const [league, member] = await Promise.all([this.load(id), this.db.get<Member>(memberKey(id, userId))]);
    return member?.status === 'in' ? league : null;
  }

  private async members(id: string): Promise<Member[]> {
    return this.everything<Member>(id, 'MEMBER#');
  }

  private async everything<T extends Item>(id: string, prefix?: string): Promise<T[]> {
    const items: T[] = [];
    let after: string | undefined;
    do {
      const page = await this.db.query<T>(leaguePk(id), { prefix, after });
      items.push(...page.items);
      after = page.next;
    } while (after);
    return items;
  }

  /** `all` still exist, `joined` are running or upcoming. Seasons that are gone drop out of `item`. */
  private async memberships(userId: string): Promise<{ item: Memberships; all: LeagueItem[]; joined: LeagueItem[] }> {
    const stored = await this.db.get<Memberships>(membershipsKey(userId));
    const ids = Object.keys(stored?.leagues ?? {});
    const all = (await Promise.all(ids.map((id) => this.load(id)))).filter((l) => l !== null);
    const leagues = Object.fromEntries(all.map((l) => [l.id, stored!.leagues[l.id]]));
    return {
      item: { ...membershipsKey(userId), v: stored?.v, leagues },
      all,
      joined: all.filter((l) => leagues[l.id] === 'in' && statusOf(l) !== 'ended'),
    };
  }

  private isFull(item: Memberships, joined: LeagueItem[], again?: string): boolean {
    const isKept = again !== undefined && again in item.leagues;
    return joined.length >= LIMITS.joined || (!isKept && Object.keys(item.leagues).length >= LIMITS.kept);
  }

  private setMembership(item: Memberships, id: string, value: 'in' | 'out'): Write {
    return { put: { ...item, leagues: { ...item.leagues, [id]: value } } as Memberships, expect: item.v ?? 'new' };
  }

  private newMember(league: LeagueItem, player: Player): Member {
    return {
      ...memberKey(league.id, player.id),
      memberId: newId(),
      userId: player.id,
      name: player.name,
      avatarUrl: player.avatarUrl,
      status: 'in',
      joinedAt: Date.now(),
      points: 0,
      played: 0,
      wins: 0,
      kaboots: 0,
      reachedAt: 0,
      ttl: league.ttl,
    };
  }

  /** The season after this member is gone, with a new owner if needed. Null when nobody would be left. */
  private async without(league: LeagueItem, member: Member): Promise<LeagueItem | null> {
    const next = { ...league, members: league.members - 1 };
    if (league.ownerId !== member.userId) return next;
    const [heir] = (await this.members(league.id))
      .filter((m) => m.status === 'in' && m.userId !== member.userId)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    return heir ? { ...next, ownerId: heir.userId! } : null;
  }

  private async takeOut(before: LeagueItem, next: LeagueItem, member: Member, status: 'left' | 'removed'): Promise<boolean> {
    const { item } = await this.memberships(member.userId!);
    return this.db.write(
      { put: next, expect: before.v! },
      { put: { ...member, status } as Member, expect: member.v! },
      this.setMembership(item, before.id, 'out')
    );
  }

  /**
   * From the first write on, the season no longer exists for anyone. What a crash leaves behind after that
   * cannot be read and expires.
   */
  private async close(league: LeagueItem): Promise<boolean> {
    if (!(await this.db.write({ remove: league, expect: league.v! }, { remove: codeKey(league.code) }))) return false;
    const rest = await this.everything(league.id);
    for (let i = 0; i < rest.length; i += 100) {
      await this.db.write(...rest.slice(i, i + 100).map((item) => ({ remove: item })));
    }
    return true;
  }

  private async shown(league: LeagueItem, userId: string): Promise<{ ok: true; league: League }> {
    const owner = await this.db.get<Member>(memberKey(league.id, league.ownerId));
    return { ok: true, league: this.view(league, userId, owner?.name ?? '') };
  }

  private view(l: LeagueItem, userId: string, ownerName: string): League {
    const { id, code, name, startsAt, endsAt, rules, points, members, maxMembers } = l;
    const mine = l.ownerId === userId;
    return { id, code, name, ownerName, mine, startsAt, endsAt, rules, points, members, maxMembers, status: statusOf(l) };
  }
}
