import {
  BiddingPhase,
  Callout,
  ClientMatchView,
  Phase,
  Seat,
  TrickPlay,
  teamOf,
} from '@kammelhom/engine';
import { SAWA_LOOK_MS } from '../animations/cardMotion';
import { soundEngine } from './sounds';

/**
 * Maps server-accepted callouts to the seat's locked voice clip
 * and the matching sound effects.
 * Never fires on hover/pointer-down.
 */
export function triggerAcceptedVoiceForCallout(c: Callout, view: ClientMatchView): void {
  const t = c.text;
  if (c.kind === 'bid') {
    if (t.includes('قبلك')) {
      soundEngine.playVoice(c.seat, 'beforeyou');
    } else if (t.includes('يقلب صن') || t.includes('قلب صن')) {
      soundEngine.playVoice(c.seat, 'turntosun');
    } else if (t.includes('تأكيد حكم')) {
      // The buyer already said `حكم`: confirming it is silent.
    } else if (t.includes('صن')) {
      soundEngine.playVoice(c.seat, 'sun');
    } else if (t.includes('أشكل') || t.includes('أشكال')) {
      soundEngine.playVoice(c.seat, 'ashkal');
    } else if (t.includes('حكم ثاني')) {
      soundEngine.playVoice(c.seat, 'hokom2');
    } else if (t.includes('حكم')) {
      soundEngine.playVoice(c.seat, 'hokom');
    } else if (t.includes('سبيت')) {
      soundEngine.playVoice(c.seat, 'spades');
    } else if (t.includes('هاص')) {
      soundEngine.playVoice(c.seat, 'hearts');
    } else if (t.includes('ديمن')) {
      soundEngine.playVoice(c.seat, 'diamonds');
    } else if (t.includes('شيريا')) {
      soundEngine.playVoice(c.seat, 'clubs');
    } else if (t === 'ولا') {
      soundEngine.playVoice(c.seat, 'wala');
    } else if (t === 'بس') {
      soundEngine.playVoice(c.seat, 'pass');
    }
  } else if (c.kind === 'double') {
    if (t.includes('قهوة')) {
      soundEngine.playVoice(c.seat, 'qahwa');
      soundEngine.playQahwa();
    } else if (t.includes('مقفول') || t.includes('مقفل')) {
      soundEngine.playVoice(c.seat, 'hokomclose');
    } else if (t.includes('مفتوح')) {
      soundEngine.playVoice(c.seat, 'hokomopen');
    } else if (t.includes('فور')) {
      soundEngine.playVoice(c.seat, 'four');
    } else if (t.includes('ثري')) {
      soundEngine.playVoice(c.seat, 'triple');
    } else if (t.includes('دبل')) {
      soundEngine.playVoice(c.seat, 'double');
    }
  } else if (c.kind === 'project') {
    // One clip per project: `سرا + سرا!` is said twice
    for (const label of t.split('+')) {
      if (label.includes('أربعمية')) soundEngine.playVoice(c.seat, '400');
      else if (label.includes('مية')) soundEngine.playVoice(c.seat, '100');
      else if (label.includes('خمسين')) soundEngine.playVoice(c.seat, '50');
      else if (label.includes('سرا')) soundEngine.playVoice(c.seat, 'sira');
    }
  } else if (c.kind === 'baloot') {
    soundEngine.playVoice(c.seat, 'baloot');
  } else if (c.kind === 'ekka') {
    soundEngine.playVoice(c.seat, 'ekkah');
  } else if (c.kind === 'sawa') {
    soundEngine.playSawa();
  } else if (c.kind === 'qayd') {
    if (t.includes('صحيح')) soundEngine.playQaydVerdict(true);
    else if (t.includes('باطل') || t.includes('خاطئ')) soundEngine.playQaydVerdict(false);
    else if (view.phase === 'qayd_review') soundEngine.playCatchBoardOpen();
  }
}

let heardEarly: string | null = null;

/** The viewer's own card lies on the table before the server answers, so it is heard then too. */
export function hearOwnCard(cardId: string): void {
  heardEarly = cardId;
  soundEngine.playCardLanding(true);
}

interface AudioMeta {
  trickReveal: { sweeping: boolean } | null;
}

/**
 * Decides which sound belongs to each server update. The game and the sound lab both use it,
 * so what you hear in the lab is what players hear.
 */
export function createGameAudio() {
  let round = { key: '', total: 0 };
  let phase: Phase | null = null;
  let biddingPhase: BiddingPhase | null = null;
  let seenCallouts = new Set<string>();
  let wasSweeping = false;

  /** Returns how long the round's result waits for its last cards, in seconds. */
  const playNewCards = (v: ClientMatchView): number => {
    const r = v.round;
    if (!r) return 0.4;
    const key = `${v.roomId}:${r.roundNumber}:${r.dealNumber}`;
    const plays: TrickPlay[] = [...r.completedTricks.flatMap((t) => t.plays), ...r.currentTrick];
    // First sight of a round sets the baseline: never replay old cards.
    const added = round.key === key ? plays.slice(round.total) : [];
    round = { key, total: plays.length };
    if (added.length === 1 && added[0].card.id !== heardEarly) {
      soundEngine.playCardLanding(added[0].seat === v.viewerSeat);
    }
    if (added.some((p) => p.card.id === heardEarly)) heardEarly = null;
    if (added.length <= 1) return 0.4;
    // Sawa took the rest in one go. In Limited mode its cards are thrown only now, and gathered after a look
    const look = phase === 'playing' ? SAWA_LOOK_MS / 1000 : 0;
    soundEngine.playCollect(look);
    return look + 0.6;
  };

  return {
    reset(): void {
      round = { key: '', total: 0 };
      phase = null;
      biddingPhase = null;
      seenCallouts = new Set();
      wasSweeping = false;
    },

    /** Call for every `game:state`, before `onMeta`. */
    onState(v: ClientMatchView): void {
      soundEngine.syncSeatActors(v.roomId, v.players);
      const resultDelay = playNewCards(v);
      const joining = phase === null; // what happened before we came is not announced again

      for (const c of v.callouts) {
        if (seenCallouts.has(c.id)) continue;
        seenCallouts.add(c.id);
        if (Date.now() - c.createdAt < 4000) triggerAcceptedVoiceForCallout(c, v);
      }

      const nextBidding = v.round?.biddingPhase ?? null;
      if (nextBidding === 'r2_fresh' && biddingPhase !== 'r2_fresh' && v.round && !joining) {
        soundEngine.playVoice(v.round.dealerSeat, 'thany');
      }
      biddingPhase = nextBidding;

      if (phase !== v.phase) {
        const myTeam = teamOf(v.viewerSeat);
        const summary = v.round?.summary;
        if (joining) {
          // Nothing: the result was heard already.
        } else if (v.phase === 'round_over' && summary) {
          const weWon = summary.pointsUs > summary.pointsThem === (myTeam === 'us');
          if (summary.outcome === 'kaboot') soundEngine.playKaboot(weWon, resultDelay);
          else if (summary.outcome !== 'qayd_valid' && summary.outcome !== 'qayd_false') {
            soundEngine.playRoundResult(weWon, resultDelay);
          }
        } else if (v.phase === 'match_over' && v.winnerTeam) {
          soundEngine.playMatchResult(v.winnerTeam === myTeam);
        }
        phase = v.phase;
      }
    },

    /** Call for every `room:meta`. Cards being gathered are heard here; nothing else plays over cards. */
    onMeta(meta: AudioMeta): void {
      const sweeping = Boolean(meta.trickReveal?.sweeping);
      if (sweeping && !wasSweeping) soundEngine.playCollect();
      wasSweeping = sweeping;
    },
  };
}
