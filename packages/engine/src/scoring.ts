import { PROJECT_LABELS_AR, projectComparisonAbnat, projectGamePoints } from './projects.js';
import { getCurrentTrickWinner, getLegalCards } from './tricks.js';
import {
  Card,
  DoubleLevel,
  GameMode,
  Project,
  ProjectSummaryItem,
  QaydResult,
  RoundOutcome,
  RoundState,
  RoundSummary,
  Seat,
  Suit,
  Team,
  TrickPlay,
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
 * Each side is rounded to the nearest 10 first, then doubled: 67 -> 70 -> 14. Only an exact 5
 * stays as it is: 65 -> 13.
 */
export function sunAbnatToPoints(abnatUs: number, abnatThem: number): { us: number; them: number } {
  const convert = (val: number) => (val % 10 === 5 ? val / 5 : Math.round(val / 10) * 2);
  return { us: convert(abnatUs), them: convert(abnatThem) };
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

  /** What a team brings to "did the buyer make it?": cards, winning projects and Baloot. */
  const comparisonAbnat = (team: Team): number =>
    (team === 'us' ? abnatUs : abnatThem) * (mode === 'sun' ? 2 : 1) +
    (winningProjectsTeam === team
      ? winningProjects.reduce((s, p) => s + projectComparisonAbnat(p, mode), 0)
      : 0) +
    (balootTeam === team ? 20 : 0);
  const buyerAbnat = comparisonAbnat(buyerTeam);
  const defenderAbnat = comparisonAbnat(opponentTeam(buyerTeam));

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
    // House rule: only the round is multiplied; projects are added after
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
      const gahwaWinner = buyerAbnat >= defenderAbnat ? buyerTeam : opponentTeam(buyerTeam);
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
      const isKhosara = buyerAbnat < defenderAbnat;
      const totalProj = projectPointsUs + projectPointsThem;

      if (isKhosara) {
        outcome = 'khosara';
        outcomeLabelAr = 'خسارة على المشتري!';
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
 * Whether the team of `seat`, who leads, wins every remaining trick whatever the others play (سوا).
 * Tries every legal continuation; a Sawa has 4 cards per hand at most, so that is quick.
 */
export function canClaimSawa(
  round: Pick<RoundState, 'hands' | 'mode' | 'trumpSuit' | 'hokmOpenMode' | 'trumpBroken'>,
  seat: Seat
): boolean {
  const { mode, trumpSuit, hokmOpenMode } = round;
  const cards = round.hands[seat].length;
  if (!mode || cards === 0 || cards > 4) return false;

  const winsAll = (hands: Record<Seat, Card[]>, lead: Seat, plays: TrickPlay[], broken: boolean): boolean => {
    if (plays.length === 4) {
      const winner = getCurrentTrickWinner(plays, mode, trumpSuit)!.seat;
      if (teamOf(winner) !== teamOf(seat)) return false;
      return hands[winner].length === 0 || winsAll(hands, winner, [], broken);
    }
    const s = ((lead + plays.length) % 4) as Seat;
    const { legalCards } = getLegalCards(hands[s], s, plays, mode, trumpSuit, hokmOpenMode, broken);
    const wins = (card: Card) =>
      winsAll(
        { ...hands, [s]: hands[s].filter((c) => c !== card) },
        lead,
        [...plays, { seat: s, card }],
        broken || (mode === 'hokm' && card.suit === trumpSuit)
      );
    return s === seat ? legalCards.some(wins) : legalCards.every(wins);
  };
  return winsAll(round.hands, seat, [], round.trumpBroken);
}
