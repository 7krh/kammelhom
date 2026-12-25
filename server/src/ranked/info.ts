import { RANK_LINES, rankAt, type OnlineFailure, type PlayMode, type PlaySettings, type RankedMe, type RankedOverview, type Season } from '@kammelhom/engine';
import { config } from '../config.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { opensAt } from './hours.js';
import { Matches } from './matches.js';
import { placementsLeft, pointsAt, skillsOf } from './points.js';
import { Seasons } from './seasons.js';

/** What staff set for the whole site. */
export interface RankedSite {
  readonly play: PlaySettings;
  isPaused(mode: PlayMode): boolean;
}

/** Seasons, matches and the ranked page. Needs only the database, so it is there without live games. */
export class RankedInfo {
  readonly seasons: Seasons;
  readonly matches: Matches;

  constructor(db: Db, private accounts: Accounts, private site: RankedSite) {
    this.seasons = new Seasons(db, config.seasonMonths);
    this.matches = new Matches(db, this.seasons);
  }

  /** The season one can play in now, or when ranked opens next if that is known. */
  protected async opening(now = Date.now()): Promise<{ season: Season | null; opensAt: number | null }> {
    const { rankedHours: hours } = this.site.play;
    const season = await this.seasons.current(now);
    if (season) {
      const next = opensAt(hours, now);
      return { season: next === null ? season : null, opensAt: next };
    }
    const planned = (await this.seasons.list()).find((s) => s.startsAt > now);
    return { season: null, opensAt: planned ? (opensAt(hours, planned.startsAt) ?? planned.startsAt) : null };
  }

  /** Why this player may not queue now, or null. */
  async cannotPlay(userId: string, now = Date.now()): Promise<OnlineFailure | null> {
    const account = await this.accounts.get(userId);
    if (!account || account.methods.length === 0) return { ok: false, code: 'SIGN_IN_REQUIRED' };
    if ((account.bannedUntil ?? 0) > now) return { ok: false, code: 'BANNED', retryAt: account.bannedUntil };
    const [standing, active, opening] = await Promise.all([
      this.matches.standing(userId),
      this.matches.activeMatch(userId),
      this.opening(now),
    ]);
    if (standing.bannedUntil > now) return { ok: false, code: 'RANKED_BANNED', retryAt: standing.bannedUntil };
    if (active) return { ok: false, code: 'IN_MATCH' };
    if (this.site.isPaused('ranked')) return { ok: false, code: 'PAUSED' };
    if (!opening.season) return { ok: false, code: 'RANKED_CLOSED', retryAt: opening.opensAt ?? undefined };
    return null;
  }

  // --- For the ranked page ---

  async overview(userId: string | null): Promise<RankedOverview> {
    const season = await this.seasons.current();
    const [opening, me, cannotPlay] = await Promise.all([
      this.opening(),
      userId && season ? this.me(userId, season) : null,
      userId ? this.cannotPlay(userId) : ({ ok: false, code: 'SIGN_IN_REQUIRED' } as const),
    ]);
    return {
      season,
      opensAt: opening.opensAt,
      lines: RANK_LINES,
      me: cannotPlay?.code === 'SIGN_IN_REQUIRED' ? null : me,
      cannotPlay,
    };
  }

  private async me(userId: string, season: Season): Promise<RankedMe> {
    const [{ rating }, board] = await Promise.all([this.matches.rating(userId, season.id), this.matches.board(season)]);
    const { games, wins } = rating;
    const isListed = board.some((r) => r.userId === userId);
    const left = placementsLeft(rating);
    const points = left ? 0 : pointsAt(rating, Date.now());
    const place = isListed ? 1 + board.filter((r) => r.userId !== userId && r.points > points).length : null;
    return { points, games, wins, rank: left ? null : rankAt(points), placementsLeft: left, place, skills: skillsOf(rating) };
  }
}
