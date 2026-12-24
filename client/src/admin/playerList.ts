import type { PlayerFilter, PlayerSort } from '@kammelhom/engine';

/** What the list of players shows. Kept here, so it is still there after looking at one of them. */
export const playerList: { show: PlayerFilter; sort: PlayerSort; name: string } = { show: 'all', sort: 'seen', name: '' };
