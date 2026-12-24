import type { AdminPerson, LiveGame, MatchKind } from '@kammelhom/engine';
import { playerName } from '../online/text';

/** What the lists of games show. Kept here, so it is still there after looking at one of them. */
export const liveList: { text: string; kind: MatchKind | ''; stuck: boolean } = { text: '', kind: '', stuck: false };
export const pastList: { player: AdminPerson | null; with: AdminPerson | null; day: string; kind: MatchKind | '' } = {
  player: null,
  with: null,
  day: '',
  kind: '',
};

/** By part of a player's name, a whole account id or the code of the table. */
export function findLive(games: LiveGame[], { text, kind, stuck }: typeof liveList): LiveGame[] {
  const asked = text.trim().toLowerCase();
  return games
    .filter((g) => (!kind || g.kind === kind) && (!stuck || g.stuck))
    .filter(
      (g) =>
        !asked ||
        g.id.toLowerCase() === asked ||
        g.people.some((p) => p.id === asked || playerName(p.name).toLowerCase().includes(asked))
    )
    .sort((a, b) => Number(b.stuck) - Number(a.stuck) || b.startedAt - a.startedAt);
}
