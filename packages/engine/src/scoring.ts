import { compareCardInTrick } from './deck.js';
import { PROJECT_LABELS_AR, projectComparisonAbnat, projectGamePoints } from './projects.js';
import {
  Card,
  DoubleLevel,
  GameMode,
  Project,
  ProjectSummaryItem,
  QaydResult,
  RoundOutcome,
  RoundSummary,
  Seat,
  Suit,
  Team,
  opponentTeam,
  teamOf,
} from './types.js';

export function doubleMultiplier(level: DoubleLevel): number {
  if (level === 'gahwa') return 1;
  return level;
}

/**
 * Converts Hokm trick Abnat (sum = 162) into game points summing to 16.
 * Standard Saudi Baloot rounding:
 * - Remainder 0..5 rounds down, 7..9 rounds up.
 * - Tie case 6 + 6 (e.g. 86 vs 76): higher rounds down, lower rounds up (8 + 8 = 16) so total is always 16.
 */
export function hokmAbnatToPoints(abnatUs: number, abnatThem: number): { us: number; them: number } {
  const rUs = abnatUs % 10;
  const rThem = abnatThem % 10;

  if (rUs === 6 && rThem === 6) {
    if (abnatUs >= abnatThem) {
      return { us: Math.floor(abnatUs / 10), them: Math.ceil(abnatThem / 10) };
    }
    return { us: Math.ceil(abnatUs / 10), them: Math.floor(abnatThem / 10) };
  }

  const convert = (val: number) => {
    const r = val % 10;
    return r >= 7 ? Math.ceil(val / 10) : Math.floor(val / 10);
  };
  return { us: convert(abnatUs), them: convert(abnatThem) };
}

/**
 * Converts Sun raw trick Abnat (sum = 130) into game points summing to 26.
 * Doubled Abnat = raw * 2 (sum = 260), rounded to nearest 10.
 */
export function sunAbnatToPoints(abnatUs: number, abnatThem: number): { us: number; them: number } {
  return {
    us: Math.round((abnatUs * 2) / 10),
    them: Math.round((abnatThem * 2) / 10),
  };
}

export interface ComputeRoundScoreInput {
  roundNumber: number;
  mode: GameMode;
  trumpSuit: Suit | null;
  buyerSeat: Seat;
  buyerTeam: Team;
  /** Team that initiated the double (always opponentTeam(buyerTeam) when doubled). */
  doublerTeam?: Team | null;
  doubleLevel: DoubleLevel;
  hokmOpenMode: 'open' | 'closed';
  abnatUs: number; // raw trick abnat (total 162 hokm / 130 sun)
  abnatThem: number;
  ardTeam?: Team | null;
  tricksWonUs: number;
  tricksWonThem: number;
  winningProjectsTeam: Team | null;
  winningProjects: Project[];
  allDeclaredProjects: Project[]; // used on Qayd (winner takes all projects)
  balootTeam: Team | null; // immune to Khosara and never doubled
  scoreUsBefore: number;
  scoreThemBefore: number;
  targetScore: number;
  forcedOutcome?: 'sawa' | 'qayd_valid' | 'qayd_false';
  qaydResult?: QaydResult;
}

export function computeRoundSummary(input: ComputeRoundScoreInput): RoundSummary {
  const {
    roundNumber,
    mode,
    trumpSuit,
    buyerSeat,
    buyerTeam,
    doublerTeam = null,
    doubleLevel,
    hokmOpenMode,
    abnatUs,
    abnatThem,
    ardTeam = null,
    tricksWonUs,
    tricksWonThem,
    winningProjectsTeam,
    winningProjects,
    allDeclaredProjects,
    balootTeam,
    scoreUsBefore,
    scoreThemBefore,
    targetScore,
    forcedOutcome,
    qaydResult,
  } = input;

  const baseRoundPoints = mode === 'hokm' ? 16 : 26;
  const mult = doubleMultiplier(doubleLevel);
  const balootPointsUs = balootTeam === 'us' ? 2 : 0;
  const balootPointsThem = balootTeam === 'them' ? 2 : 0;

  let projectPointsUs = 0;
  let projectPointsThem = 0;
  if (winningProjectsTeam === 'us') {
    projectPointsUs = winningProjects.reduce((s, p) => s + projectGamePoints(p, mode), 0);
  } else if (winningProjectsTeam === 'them') {
    projectPointsThem = winningProjects.reduce((s, p) => s + projectGamePoints(p, mode), 0);
  }

  let pointsUs = 0;
  let pointsThem = 0;
  let outcome: RoundOutcome = 'normal';
  let outcomeLabelAr = 'انتهت الجولة';

  // 1. Qayd resolution (القيد)
  if (qaydResult && (forcedOutcome === 'qayd_valid' || forcedOutcome === 'qayd_false')) {
    outcome = forcedOutcome;
    const winnerTeam: Team = qaydResult.valid
      ? qaydResult.accuserTeam
      : opponentTeam(qaydResult.accuserTeam);

    const allProjPts = allDeclaredProjects.reduce((s, p) => s + projectGamePoints(p, mode), 0);
    // Standard Baloot: base round points multiply by doubleLevel,
    // and project points are added AFTER the multiplier.
    // TODO(Section 8 / UNVERIFIED): verify against Qayd/doubled traces whether projects multiply in any branch.
    const totalAward =
      doubleLevel === 'gahwa'
        ? targetScore
        : baseRoundPoints * mult + allProjPts;

    if (winnerTeam === 'us') {
      pointsUs = totalAward + balootPointsUs;
      pointsThem = balootPointsThem;
      projectPointsUs = allProjPts;
      projectPointsThem = 0;
    } else {
      pointsThem = totalAward + balootPointsThem;
      pointsUs = balootPointsUs;
      projectPointsThem = allProjPts;
      projectPointsUs = 0;
    }
    outcomeLabelAr = qaydResult.valid ? 'قيد صحيح!' : 'قيد باطل!';
  } else {
    // 2. Normal / Kaboot / Khosara / Gahwa / Sawa
    const kabootWinner: Team | null =
      tricksWonUs === 8 ? 'us' : tricksWonThem === 8 ? 'them' : null;

    if (doubleLevel === 'gahwa') {
      // Gahwa: whoever wins the round wins the entire match (152+)
      const buyerComparisonAbnat =
        (buyerTeam === 'us' ? abnatUs : abnatThem) * (mode === 'sun' ? 2 : 1) +
        (winningProjectsTeam === buyerTeam
          ? winningProjects.reduce((s, p) => s + projectComparisonAbnat(p, mode), 0)
          : 0);
      const defTeam = opponentTeam(buyerTeam);
      const defComparisonAbnat =
        (defTeam === 'us' ? abnatUs : abnatThem) * (mode === 'sun' ? 2 : 1) +
        (winningProjectsTeam === defTeam
          ? winningProjects.reduce((s, p) => s + projectComparisonAbnat(p, mode), 0)
          : 0);

      const gahwaWinner = buyerComparisonAbnat >= defComparisonAbnat ? buyerTeam : defTeam;
      outcome = 'gahwa';
      outcomeLabelAr = 'قهوة! فوز فوري بالصكة';
      if (gahwaWinner === 'us') pointsUs = targetScore;
      else pointsThem = targetScore;
    } else if (kabootWinner) {
      // Kaboot: 25 in Hokm, 44 in Sun (+ Kaboot winner's own winning projects only; loser's projects are cancelled!)
      outcome = 'kaboot';
      outcomeLabelAr = 'كبّوت!';
      const kabootPts = mode === 'hokm' ? 25 : 44;
      if (kabootWinner === 'us') {
        pointsUs = kabootPts + projectPointsUs + balootPointsUs;
        pointsThem = balootPointsThem;
        projectPointsThem = 0;
      } else {
        pointsThem = kabootPts + projectPointsThem + balootPointsThem;
        pointsUs = balootPointsUs;
        projectPointsUs = 0;
      }
    } else {
      // Compare buyer vs defender for Khosara (خسارة)
      const usCompAbnat =
        abnatUs * (mode === 'sun' ? 2 : 1) +
        (winningProjectsTeam === 'us'
          ? winningProjects.reduce((s, p) => s + projectComparisonAbnat(p, mode), 0)
          : 0);
      const themCompAbnat =
        abnatThem * (mode === 'sun' ? 2 : 1) +
        (winningProjectsTeam === 'them'
          ? winningProjects.reduce((s, p) => s + projectComparisonAbnat(p, mode), 0)
          : 0);

      const buyerAbnat = buyerTeam === 'us' ? usCompAbnat : themCompAbnat;
      const defenderAbnat = buyerTeam === 'us' ? themCompAbnat : usCompAbnat;

      const isKhosara = buyerAbnat < defenderAbnat;
      const totalProj = projectPointsUs + projectPointsThem;

      if (isKhosara) {
        outcome = 'khosara';
        outcomeLabelAr = 'خسارة على المشتري!';
        // Standard Baloot: base round points multiply, projects added after multiplier.
        // TODO(Section 8 / UNVERIFIED): verify doubled project multiplication against rounds.
        const defPts = baseRoundPoints * mult + totalProj;
        if (buyerTeam === 'us') {
          pointsThem = defPts + balootPointsThem;
          pointsUs = balootPointsUs;
        } else {
          pointsUs = defPts + balootPointsUs;
          pointsThem = balootPointsThem;
        }
      } else {
        outcome = forcedOutcome === 'sawa' ? 'sawa' : 'normal';
        outcomeLabelAr =
          forcedOutcome === 'sawa'
            ? 'سوا! كسب الأكلات المتبقية'
            : doubleLevel > 1
              ? `فوز مدبّل (×${mult})`
              : 'نهاية الجولة';

        const base =
          mode === 'hokm'
            ? hokmAbnatToPoints(abnatUs, abnatThem)
            : sunAbnatToPoints(abnatUs, abnatThem);

        if (mult > 1) {
          // Tutorial rule:
          // "في حال تعادل الفريقين بعدد الأبناط فيكون الفريق المدبل في هذه الحالة خاسرًا للعبة إذا كانت حكم أو صن."
          // On equal Abnat in a doubled round (Hokm or Sun), the doubling team LOSES (never splits 50/50!).
          const effectiveDoublerTeam: Team = doublerTeam ?? opponentTeam(buyerTeam);
          const winnerTeam: Team =
            buyerAbnat === defenderAbnat
              ? opponentTeam(effectiveDoublerTeam)
              : buyerTeam;
          const winnerAll = baseRoundPoints * mult + totalProj;
          if (winnerTeam === 'us') {
            pointsUs = winnerAll + balootPointsUs;
            pointsThem = balootPointsThem;
          } else {
            pointsThem = winnerAll + balootPointsThem;
            pointsUs = balootPointsUs;
          }
        } else {
          pointsUs = base.us + projectPointsUs + balootPointsUs;
          pointsThem = base.them + projectPointsThem + balootPointsThem;
        }
      }
    }
  }

  const projectItems: ProjectSummaryItem[] = [];
  if (winningProjectsTeam) {
    for (const p of winningProjects) {
      projectItems.push({
        type: p.type,
        labelAr: PROJECT_LABELS_AR[p.type],
        abnat: p.abnat,
        team: winningProjectsTeam,
      });
    }
  }
  if (balootTeam) {
    projectItems.push({
      type: 'baloot',
      labelAr: 'بلوت',
      abnat: 20,
      team: balootTeam,
    });
  }

  const trickAbnatUs = ardTeam === 'us' ? Math.max(0, abnatUs - 10) : abnatUs;
  const trickAbnatThem = ardTeam === 'them' ? Math.max(0, abnatThem - 10) : abnatThem;
  const buyerSucceeded =
    buyerTeam === 'us' ? pointsUs >= pointsThem : pointsThem >= pointsUs;

  return {
    roundNumber,
    mode,
    trumpSuit,
    buyerSeat,
    buyerTeam,
    doubleLevel,
    hokmOpenMode,
    trickAbnatUs,
    trickAbnatThem,
    ardTeam,
    abnatUs,
    abnatThem,
    projectItems,
    projectPointsUs,
    projectPointsThem,
    balootPointsUs,
    balootPointsThem,
    pointsUs,
    pointsThem,
    totalUsAfter: scoreUsBefore + pointsUs,
    totalThemAfter: scoreThemBefore + pointsThem,
    buyerSucceeded,
    outcome,
    outcomeLabelAr,
    qaydResult,
  };
}

/**
 * Checks whether `seat` (who must be on lead at the start of a trick) is guaranteed
 * to win ALL remaining tricks without losing control (سوا).
 */
export function canClaimSawa(
  hands: Record<Seat, Card[]>,
  seat: Seat,
  mode: GameMode,
  trumpSuit: Suit | null
): boolean {
  const myHand = hands[seat];
  if (myHand.length === 0) return false;

  const opponentSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter(
    (s) => teamOf(s) !== teamOf(seat)
  );
  const opponentCards: Card[] = opponentSeats.flatMap((s) => hands[s]);

  // If Hokm and opponents still hold trumps, player must hold strictly more or unbeatable trumps first
  if (mode === 'hokm' && trumpSuit) {
    const oppTrumps = opponentCards.filter((c) => c.suit === trumpSuit);
    const myTrumps = myHand.filter((c) => c.suit === trumpSuit);
    // Simple strict proof: if opponents hold ANY trump, player must have at least as many trumps
    // AND every opponent trump must be beaten by player's lowest trump (or player pulls all trumps first)
    if (oppTrumps.length > 0) {
      if (myTrumps.length < oppTrumps.length) return false;
      const highestOppTrump = oppTrumps.reduce((best, c) =>
        compareCardInTrick(c, best, trumpSuit, mode, trumpSuit) > 0 ? c : best
      );
      // Player must hold enough trumps strictly higher than highestOppTrump to draw them all
      const myHigherTrumps = myTrumps.filter(
        (c) => compareCardInTrick(c, highestOppTrump, trumpSuit, mode, trumpSuit) > 0
      );
      const maxOppSingleSeatTrumps = Math.max(
        ...opponentSeats.map((s) => hands[s].filter((c) => c.suit === trumpSuit).length)
      );
      if (myHigherTrumps.length < maxOppSingleSeatTrumps) return false;
    }
  }

  // For every non-trump card (or all cards in Sun), player's cards in each suit must beat every opponent card in that suit
  const suits = new Set(myHand.map((c) => c.suit));
  for (const suit of suits) {
    if (mode === 'hokm' && suit === trumpSuit) continue;
    const oppSuitCards = opponentCards.filter((c) => c.suit === suit);
    if (oppSuitCards.length === 0) continue;
    const mySuitCards = myHand.filter((c) => c.suit === suit);
    const highestOpp = oppSuitCards.reduce((best, c) =>
      compareCardInTrick(c, best, suit, mode, trumpSuit) > 0 ? c : best
    );
    const allMineBeatOpp = mySuitCards.every(
      (c) => compareCardInTrick(c, highestOpp, suit, mode, trumpSuit) > 0
    );
    if (!allMineBeatOpp) return false;
  }

  return true;
}
