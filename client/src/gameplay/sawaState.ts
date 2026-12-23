import { ClientMatchView, SAWA_MAX_CARDS_ERROR_AR } from '@kammelhom/engine';

export interface SawaState {
  /**
   * Standard Sawa rules:
   * - Available only when leading a trick (`currentTrick.length === 0`), online, seated human.
   * - Guided (`guided`) mode: maximum 4 cards, and `canUseStandardSawa` requires `canClaimSawaNow === true`.
   *   Clicking with `> 4` cards displays `SAWA_MAX_CARDS_ERROR_AR` and must not emit `game:sawa`.
   * - Free (`qayd`) mode: `canUseStandardSawa` is true for any lead (no guarantee hint).
   */
  canUseStandardSawa: boolean;
  /** True in guided mode when viewer is on lead with >4 cards so clicking shows `blockedMessageAr` instead of sending. */
  tooManyCardsBlocked: boolean;
  blockedMessageAr: string | null;
  specialSawaSupported: boolean;
  isFireModeActive: boolean;
  effectivePrice: number | null;
  canAffordSpecialSawa: boolean;
  canUseSpecialSawa: boolean;
  canOpenSawaPanel: boolean;
}

export function computeSawaState(
  match: ClientMatchView,
  options?: {
    isOffline?: boolean;
    isSpectator?: boolean;
    isFireModeActive?: boolean;
    specialSawaSupported?: boolean;
    userAces?: number;
    effectivePrice?: number | null;
  }
): SawaState {
  const round = match.round;
  const viewer = match.viewerSeat;
  const me = match.players[viewer];
  const isOffline = Boolean(options?.isOffline);
  const isSpectator = Boolean(options?.isSpectator);

  const canPlayCard =
    match.phase === 'playing' &&
    round !== null &&
    !round.awaitingLastTrickFinalize &&
    round.turnSeat === viewer;
  const emptyCardsOnFloor = round !== null && round.currentTrick.length === 0;
  const isHumanSeated = !isSpectator && Boolean(me && !me.isBot);
  const handLen = round?.myHand.length ?? 0;

  const isLead = canPlayCard && emptyCardsOnFloor && isHumanSeated && !isOffline;
  const tooManyCardsBlocked = isLead && match.settings.ruleMode === 'guided' && handLen > 4;
  const blockedMessageAr = tooManyCardsBlocked ? SAWA_MAX_CARDS_ERROR_AR : null;

  const canUseStandardSawa =
    isLead &&
    handLen >= 1 &&
    !tooManyCardsBlocked &&
    Boolean(round?.canClaimSawaNow);

  const specialSawaSupported = Boolean(options?.specialSawaSupported);
  const isFireModeActive = Boolean(options?.isFireModeActive);
  const effectivePrice = options?.effectivePrice ?? null;
  const userAces = options?.userAces ?? 0;
  const canAffordSpecialSawa =
    specialSawaSupported &&
    effectivePrice !== null &&
    userAces >= effectivePrice;

  const canUseSpecialSawa =
    specialSawaSupported &&
    isFireModeActive &&
    canAffordSpecialSawa &&
    isLead;

  return {
    canUseStandardSawa,
    tooManyCardsBlocked,
    blockedMessageAr,
    specialSawaSupported,
    isFireModeActive,
    effectivePrice,
    canAffordSpecialSawa,
    canUseSpecialSawa,
    canOpenSawaPanel: canUseStandardSawa || canUseSpecialSawa,
  };
}
