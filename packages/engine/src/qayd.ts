import { canClaimSawa, computeRoundSummary } from './scoring.js';
import {
  Callout,
  MatchState,
  QaydClaim,
  QaydResult,
  Seat,
  ViolationType,
  teamOf,
} from './types.js';

/** Arabic Qayd labels */
export const VIOLATION_LABELS_AR: Record<ViolationType, string> = {
  NO_FOLLOW_SUIT: 'قاطع',
  NO_TRUMP_CUT: 'ما دق بحكم',
  NO_OVERTRUMP: 'ما كبر بحكم',
  CLOSED_HOKM_LEAD: 'ربع في الدبل',
  WRONG_EKKA: 'إكة خاطئة',
  WRONG_SAWA: 'سوا خطأ',
};

export const QAYD_REVIEW_TIMEOUT_MS = 35_000;

function pushCallout(
  state: MatchState,
  seat: Seat,
  text: string,
  kind: Callout['kind']
): void {
  state.callouts = [
    ...state.callouts.slice(-11),
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seat,
      text,
      kind,
      createdAt: Date.now(),
    },
  ];
}

function finalizeQaydResolution(
  state: MatchState,
  accuserSeat: Seat,
  qaydResult: QaydResult
): void {
  const round = state.round!;
  const allDeclared = [
    ...round.declaredProjects[0],
    ...round.declaredProjects[1],
    ...round.declaredProjects[2],
    ...round.declaredProjects[3],
  ];

  const balootTeam =
    round.balootHolderSeat !== null && round.balootDeclaredCount >= 2
      ? teamOf(round.balootHolderSeat)
      : null;

  const summary = computeRoundSummary({
    roundNumber: round.roundNumber,
    mode: round.mode!,
    trumpSuit: round.trumpSuit,
    buyerSeat: round.buyerSeat!,
    buyerTeam: round.buyerTeam!,
    doublerTeam: round.doublerSeat !== null ? teamOf(round.doublerSeat) : null,
    doubleLevel: round.doubleLevel,
    hokmOpenMode: round.hokmOpenMode,
    abnatUs: 0,
    abnatThem: 0,
    tricksWonUs: 0,
    tricksWonThem: 0,
    winningProjectsTeam: round.winningProjectsTeam,
    winningProjects: round.winningProjects,
    allDeclaredProjects: allDeclared,
    balootTeam,
    scoreUsBefore: state.scoreUs,
    scoreThemBefore: state.scoreThem,
    targetScore: state.settings.targetScore,
    forcedOutcome: qaydResult.valid ? 'qayd_valid' : 'qayd_false',
    qaydResult,
  });

  round.qaydResult = qaydResult;
  round.qaydSession = null;
  round.pendingSawa = null;
  round.awaitingLastTrickFinalize = false;
  round.summary = summary;

  state.scoreUs = summary.totalUsAfter;
  state.scoreThem = summary.totalThemAfter;
  state.history.push(summary);
  // Stay in `qayd_verdict` so all 4 players see verdict screen (`نتيجة القيد: صحيح / خاطئ`)
  // with pink offending card + green proof card + `إغلاق` button before opening `النشرة`!
  state.phase = 'qayd_verdict';

  pushCallout(
    state,
    accuserSeat,
    qaydResult.valid ? 'قيد صحيح!' : 'قيد خاطئ!',
    'qayd'
  );
}

/**
 * Opens `اكشف الورق` Qayd inspection modal, pausing the round and REVEALING ALL 4 HANDS.
 * Only permitted in Free (`qayd`) mode during `playing` once >= 1 card has been played.
 */
export function openQayd(state: MatchState, accuserSeat: Seat): { ok: boolean; error?: string } {
  if (state.settings.ruleMode !== 'qayd') {
    return { ok: false, error: 'نظام القيد غير مفعّل في وضع اللعب المحدود' };
  }
  const round = state.round;
  if (!round) return { ok: false, error: 'لا توجد جولة نشطة' };
  if (state.phase !== 'playing') {
    return { ok: false, error: 'لا يمكن طلب القيد في هذه المرحلة' };
  }
  if (round.qaydResult) {
    return { ok: false, error: 'تم حسم هذه الجولة بالقيد بالفعل' };
  }
  const totalPlayedCards =
    round.completedTricks.length * 4 + round.currentTrick.length;
  if (totalPlayedCards === 0) {
    return { ok: false, error: 'لم تُلعب أي ورقة بعد لطلب القيد' };
  }

  const now = Date.now();
  round.qaydSession = {
    accuserSeat,
    previousPhase: 'playing',
    openedAt: now,
    deadlineAt: now + QAYD_REVIEW_TIMEOUT_MS,
  };
  state.phase = 'qayd_review';
  pushCallout(state, accuserSeat, 'قيد!', 'qayd');
  return { ok: true };
}

/**
 * Resolves a Qayd review timeout (or explicit "no cheat found" close) when `اكشف الورق` was opened.
 * Because all 4 hidden hands were already exposed, failing to prove a violation results in a False Qayd!
 */
export function resolveQaydNoCheat(
  state: MatchState,
  accuserSeat?: Seat
): { ok: boolean; result?: QaydResult; error?: string } {
  const round = state.round;
  if (!round || state.phase !== 'qayd_review' || !round.qaydSession) {
    return { ok: false, error: 'لا توجد جلسة قيد مفتوحة' };
  }
  const actualAccuser = accuserSeat ?? round.qaydSession.accuserSeat;
  const qaydResult: QaydResult = {
    accuserSeat: actualAccuser,
    accuserTeam: teamOf(actualAccuser),
    claim: {},
    valid: false,
    summaryAr: 'لا يوجد غش — قيد خاطئ!',
  };
  finalizeQaydResolution(state, actualAccuser, qaydResult);
  return { ok: true, result: qaydResult };
}

/**
 * Cancels an open Qayd session ONLY when explicitly needed by internal callers.
 */
export function cancelQayd(
  state: MatchState,
  seat: Seat,
  forceTimeout = false
): { ok: boolean; error?: string } {
  const round = state.round;
  if (!round || state.phase !== 'qayd_review' || !round.qaydSession) {
    return { ok: false, error: 'لا توجد جلسة قيد مفتوحة' };
  }
  if (!forceTimeout && round.qaydSession.accuserSeat !== seat) {
    return { ok: false, error: 'فقط طالب القيد يمكنه الإغلاق' };
  }
  // Because `اكشف الورق` revealed all 4 hidden hands, resolve as false Qayd (`لا يوجد غش`) rather than allowing free peeking!
  resolveQaydNoCheat(state, round.qaydSession.accuserSeat);
  return { ok: true };
}

/**
 * Transitions from `qayd_verdict` (`نتيجة القيد: صحيح / خاطئ`) to `round_over` (`النشرة`)
 * when clicking `إغلاق`.
 */
export function dismissQaydVerdict(state: MatchState): { ok: boolean } {
  if (state.phase !== 'qayd_verdict') {
    return { ok: false };
  }
  state.phase = 'round_over';
  return { ok: true };
}

/**
 * Verifies a submitted `اكشف الورق` Qayd claim
 * against the authoritative server violation ledger:
 * - Card 1 (Pink / `playedCardId`): the offending play in `trickIndex` by `offenderSeat`
 * - Card 2 (Green / `proofCardId`): the proof card from a later trick OR from `offenderSeat`'s revealed hand
 *   (proving they held the required suit / trump / higher trump / non-trump card).
 * - Violation Type (`قاطع` / `ربع في الدبل` / `ما كبر بحكم` / `ما دق بحكم`).
 */
export function submitQaydClaim(
  state: MatchState,
  accuserSeat: Seat,
  claim: QaydClaim
): { ok: boolean; result?: QaydResult; error?: string } {
  const round = state.round;
  if (!round || state.phase !== 'qayd_review' || !round.qaydSession) {
    return { ok: false, error: 'لا توجد جلسة قيد مفتوحة' };
  }
  if (round.qaydSession.accuserSeat !== accuserSeat) {
    return { ok: false, error: 'ليس دورك لتقديم القيد' };
  }
  if (!round.mode || round.buyerSeat === null || round.buyerTeam === null) {
    return { ok: false, error: 'بيانات الجولة غير مكتملة' };
  }
  if (claim.offenderSeat === undefined || claim.trickIndex === undefined) {
    return { ok: false, error: 'يجب اختيار الورقة المخالفة أولاً' };
  }

  const accuserTeam = teamOf(accuserSeat);
  if (teamOf(claim.offenderSeat) === accuserTeam) {
    return { ok: false, error: 'يجب اختيار أحد لاعبي الفريق الخصم للقيد عليه' };
  }

  // Match against server-recorded violations
  const matched = round.violations.find((v) => {
    if (v.trickIndex !== claim.trickIndex) return false;
    if (v.offenderSeat !== claim.offenderSeat) return false;
    if (claim.violationType && v.type !== claim.violationType) return false;
    if (claim.playedCardId && v.playedCard.id !== claim.playedCardId) return false;
    if (claim.proofCardId) {
      return v.requiredCards.some((c) => c.id === claim.proofCardId);
    }
    // If proofCardId wasn't passed, CLOSED_HOKM_LEAD is valid on 1 card; others require proof if passed or match directly
    return true;
  });

  const valid = Boolean(matched);
  const resolvedType = matched?.type ?? claim.violationType ?? 'NO_FOLLOW_SUIT';
  const typeLabel = VIOLATION_LABELS_AR[resolvedType];

  const qaydResult: QaydResult = {
    accuserSeat,
    accuserTeam,
    claim: { ...claim, violationType: resolvedType },
    valid,
    violationType: resolvedType,
    offendingCardId: matched?.playedCard.id ?? claim.playedCardId,
    proofCardId: claim.proofCardId ?? matched?.requiredCards[0]?.id,
    matchedViolation: matched,
    summaryAr: valid
      ? `قيد صحيح (${typeLabel}) في الأكلة ${claim.trickIndex + 1}`
      : `قيد خاطئ — لم تثبت مخالفة (${typeLabel})`,
  };

  finalizeQaydResolution(state, accuserSeat, qaydResult);
  return { ok: true, result: qaydResult };
}

/**
 * Direct `إكة خاطئة` Qayd (Hokm Free mode only):
 * Checks if any opponent declared Ekka on a card when a higher card of that suit remained unplayed.
 */
export function submitWrongEkkaQayd(
  state: MatchState,
  accuserSeat: Seat
): { ok: boolean; result?: QaydResult; error?: string } {
  if (state.settings.ruleMode !== 'qayd') {
    return { ok: false, error: 'نظام القيد غير مفعّل في وضع اللعب المحدود' };
  }
  const round = state.round;
  if (!round || state.phase !== 'playing' || round.mode !== 'hokm') {
    return { ok: false, error: 'قيد الإكة الخاطئة متاح في جولات الحكم فقط' };
  }
  if (round.qaydResult) {
    return { ok: false, error: 'تم حسم هذه الجولة بالقيد بالفعل' };
  }

  const accuserTeam = teamOf(accuserSeat);
  const matched = round.violations.find(
    (v) => v.type === 'WRONG_EKKA' && teamOf(v.offenderSeat) !== accuserTeam
  );

  const valid = Boolean(matched);
  const qaydResult: QaydResult = {
    accuserSeat,
    accuserTeam,
    claim: {
      violationType: 'WRONG_EKKA',
      trickIndex: matched?.trickIndex,
      offenderSeat: matched?.offenderSeat,
      playedCardId: matched?.playedCard.id,
    },
    valid,
    violationType: 'WRONG_EKKA',
    offendingCardId: matched?.playedCard.id,
    proofCardId: matched?.requiredCards[0]?.id,
    matchedViolation: matched,
    summaryAr: valid
      ? `قيد صحيح (إكة خاطئة) في الأكلة ${(matched?.trickIndex ?? 0) + 1}`
      : 'قيد خاطئ — لم يرتكب الخصم إكة خاطئة',
  };

  finalizeQaydResolution(state, accuserSeat, qaydResult);
  return { ok: true, result: qaydResult };
}

/**
 * Direct `سوا خطأ` Qayd (`تقييد سوا`):
 * Allowed ONLY when an opponent called Sawa (`state.phase === 'sawa_pending'`).
 * Checks whether the Sawa caller was genuinely guaranteed to win all remaining tricks.
 */
export function challengePendingSawa(
  state: MatchState,
  accuserSeat: Seat
): { ok: boolean; result?: QaydResult; error?: string } {
  if (state.settings.ruleMode !== 'qayd') {
    return { ok: false, error: 'نظام القيد غير مفعّل في وضع اللعب المحدود' };
  }
  const round = state.round;
  if (!round || state.phase !== 'sawa_pending' || !round.pendingSawa || !round.mode) {
    return { ok: false, error: 'لا يوجد طلب سوا من الخصم لقيده' };
  }
  const sawaSeat = round.pendingSawa.seat;
  const accuserTeam = teamOf(accuserSeat);
  if (teamOf(sawaSeat) === accuserTeam) {
    return { ok: false, error: 'لا يمكنك تقييد سوا فريقك' };
  }

  const isGuaranteed = canClaimSawa(round.hands, sawaSeat, round.mode, round.trumpSuit);
  const valid = !isGuaranteed;

  const qaydResult: QaydResult = {
    accuserSeat,
    accuserTeam,
    claim: {
      violationType: 'WRONG_SAWA',
      offenderSeat: sawaSeat,
    },
    valid,
    violationType: 'WRONG_SAWA',
    summaryAr: valid
      ? 'تقييد سوا: قيد صحيح! أوراق الخصم غير مضمونة'
      : 'تقييد سوا: قيد خاطئ! سوا الخصم صحيحة ومضمونة',
  };

  finalizeQaydResolution(state, accuserSeat, qaydResult);
  return { ok: true, result: qaydResult };
}
