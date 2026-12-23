import { ClientMatchView, teamOf } from '@kammelhom/engine';

export type CatchButtonKind = 'wrong_sawa' | 'wrong_ekka' | 'open_cards';

export interface CatchButtonsState {
  wrongSawaVisible: boolean;
  wrongSawaEnabled: boolean;
  wrongEkkaVisible: boolean;
  wrongEkkaEnabled: boolean;
  openCardsVisible: boolean;
  openCardsEnabled: boolean;
}

export interface CatchDispatchPayload {
  kind: CatchButtonKind;
  cheatingData: null | { predefined: 'wrong_sawa' | 'wrong_ekka' };
}

/**
 * Catch Menu state derivation:
 * - Only active in Free (`qayd`) mode (`IsCheatingAllowed === true`).
 * - Wrong Sawa (`سوا خطأ`): enabled only when an opponent has a pending Sawa (`phase === 'sawa_pending'`).
 * - Wrong Ekka (`إكة خاطئة`): visible in Hokm only; enabled in Free Hokm during play once >= 1 card played.
 * - Open Cards (`اكشف الورق`): enabled in Free mode during play once >= 1 card played.
 */
export function computeCatchButtonsState(match: ClientMatchView): CatchButtonsState {
  const round = match.round;
  const isCheatingAllowed = match.settings.ruleMode === 'qayd';
  const viewerTeam = teamOf(match.viewerSeat);

  const pendingSawa = round?.pendingSawa ?? null;
  const opponentCalledPendingSawa =
    match.phase === 'sawa_pending' &&
    pendingSawa !== null &&
    teamOf(pendingSawa.seat) !== viewerTeam;

  const isHokm = round?.mode === 'hokm';
  const hasPlayedCards =
    round !== null &&
    round.completedTricks.length * 4 + round.currentTrick.length > 0;
  const isPlaying = match.phase === 'playing';

  return {
    wrongSawaVisible: true,
    wrongSawaEnabled: isCheatingAllowed && opponentCalledPendingSawa,
    wrongEkkaVisible: Boolean(isHokm),
    wrongEkkaEnabled: Boolean(isHokm) && isCheatingAllowed && isPlaying && hasPlayedCards,
    openCardsVisible: true,
    openCardsEnabled: isCheatingAllowed && isPlaying && hasPlayedCards,
  };
}

export function buildCatchPayload(kind: CatchButtonKind): CatchDispatchPayload {
  if (kind === 'open_cards') {
    return { kind, cheatingData: null };
  }
  return { kind, cheatingData: { predefined: kind } };
}
