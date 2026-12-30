import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  SAWA_MAX_CARDS_ERROR_AR,
  createCard,
  createClientView,
  createMatchState,
  placeBid,
  playCard,
  startMatch,
  type MatchState,
  type Seat,
  type SeatPlayer,
} from '@kammelhom/engine';
import {
  CARD_PLAY_SOUND_URLS,
  SFX,
  COLLECT_SOUND_URLS,
  DEAL_SOUND_URLS,
  createTakePicker,
  soundEngine,
} from '../../audio/sounds';
import {
  BALOOT_VOICE_ACTORS,
  assignMatchVoiceActors,
} from '../../audio/voiceActors';
import { createGameAudio, triggerAcceptedVoiceForCallout } from '../../audio/gameAudio';
import { FIRST_DEAL_PACKETS_MS, firstDealDelayMs } from '../../animations/cardMotion';
import {
  computeTableControlsState,
  isPlannedBidStillValid,
} from '../controlsState';

function makeHumanSeatPlayers(): Record<Seat, SeatPlayer> {
  return {
    0: { seat: 0, id: 'p0', name: 'لاعب 0', isBot: false, connected: true },
    1: { seat: 1, id: 'p1', name: 'لاعب 1', isBot: false, connected: true },
    2: { seat: 2, id: 'p2', name: 'لاعب 2', isBot: false, connected: true },
    3: { seat: 3, id: 'p3', name: 'لاعب 3', isBot: false, connected: true },
  };
}

function makeRng(seedStart = 12345): () => number {
  let seed = seedStart;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

describe('Acceptance #13 & #14 & #19: Audio and Voice Actor Lock', () => {
  it('locks one voice per seat for the whole match and maps every accepted callout to the exact voice clip', () => {
    const actors = assignMatchVoiceActors('MATCH-SEED-99');
    expect(new Set(Object.values(actors)).size).toBe(4);
    for (const s of [0, 1, 2, 3] as Seat[]) {
      expect(BALOOT_VOICE_ACTORS).toContain(actors[s]);
    }
    soundEngine.setMatchSeed('MATCH-SEED-99');
    for (const s of [0, 1, 2, 3] as Seat[]) {
      expect(soundEngine.getSeatActor(s)).toBe(actors[s]);
    }

    const playVoiceSpy = vi.spyOn(soundEngine, 'playVoice').mockImplementation(() => {});
    const playStampSpy = vi.spyOn(soundEngine, 'playStamp').mockImplementation(() => {});
    const playSawaSpy = vi.spyOn(soundEngine, 'playSawa').mockImplementation(() => {});
    const playVerdictSpy = vi.spyOn(soundEngine, 'playQaydVerdict').mockImplementation(() => {});

    const state = createMatchState('v-test', makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(state, makeRng(11));
    const view = createClientView(state, 0);

    const expectedVoicePairs: Array<[string, 'bid' | 'double' | 'project' | 'baloot' | 'ekka', string]> = [
      ['صن!', 'bid', 'sun'],
      ['حكم ♠', 'bid', 'hokom'],
      ['حكم ثاني', 'bid', 'hokom2'],
      ['يقلب صن!', 'bid', 'turntosun'],
      ['قبلك!', 'bid', 'beforeyou'],
      ['أشكل!', 'bid', 'ashkal'],
      ['بس', 'bid', 'pass'],
      ['ولا', 'bid', 'wala'],
      ['سبيت ♠', 'bid', 'spades'],
      ['هاص ♥', 'bid', 'hearts'],
      ['ديمن ♦', 'bid', 'diamonds'],
      ['شيريا ♣', 'bid', 'clubs'],
      ['دبل!', 'double', 'double'],
      ['دبل مفتوح', 'double', 'hokomopen'],
      ['دبل مقفل', 'double', 'hokomclose'],
      ['ثري!', 'double', 'triple'],
      ['فور!', 'double', 'four'],
      ['فور مفتوح', 'double', 'hokomopen'],
      ['فور مقفل', 'double', 'hokomclose'],
      ['قهوة!', 'double', 'qahwa'],
      ['سرا!', 'project', 'sira'],
      ['خمسين!', 'project', '50'],
      ['مية!', 'project', '100'],
      ['أربعمية!', 'project', '400'],
      ['بلوت!', 'baloot', 'baloot'],
      ['إكة!', 'ekka', 'ekkah'],
    ];

    for (const [text, kind, expectedClip] of expectedVoicePairs) {
      playVoiceSpy.mockClear();
      triggerAcceptedVoiceForCallout(
        { id: `c-${text}`, seat: 2, text, kind, createdAt: Date.now() },
        view
      );
      expect(playVoiceSpy).toHaveBeenCalledWith(2, expectedClip);
    }
    // One clip per project, in order; `أكبر!` has none
    const projectClips = (text: string) => {
      playVoiceSpy.mockClear();
      triggerAcceptedVoiceForCallout({ id: text, seat: 2, text, kind: 'project', createdAt: Date.now() }, view);
      return playVoiceSpy.mock.calls.map((call) => call[1]);
    };
    expect(projectClips('سرا + سرا!')).toEqual(['sira', 'sira']);
    expect(projectClips('مية + سرا!')).toEqual(['100', 'sira']);
    expect(projectClips('أربعمية + خمسين!')).toEqual(['400', '50']);
    expect(projectClips('أكبر!')).toEqual([]);
    // The buyer already said `حكم`: confirming it must not say it again
    playVoiceSpy.mockClear();
    triggerAcceptedVoiceForCallout(
      { id: 'c-confirm', seat: 2, text: 'تأكيد حكم ♠', kind: 'bid', createdAt: Date.now() },
      view
    );
    expect(playVoiceSpy).not.toHaveBeenCalled();
    // Buys and doubles are heard with their stamp on the table (ContractStamp), not with the word
    expect(playStampSpy).not.toHaveBeenCalled();

    triggerAcceptedVoiceForCallout(
      { id: 'c-sawa', seat: 1, text: 'سوا!', kind: 'sawa', createdAt: Date.now() },
      view
    );
    expect(playSawaSpy).toHaveBeenCalledTimes(1);

    triggerAcceptedVoiceForCallout(
      { id: 'c-qv', seat: 1, text: 'قيد صحيح!', kind: 'qayd', createdAt: Date.now() },
      view
    );
    expect(playVerdictSpy).toHaveBeenCalledWith(true);

    playVoiceSpy.mockRestore();
    playStampSpy.mockRestore();
    playSawaSpy.mockRestore();
    playVerdictSpy.mockRestore();
  });

  it('card plays use every take, never repeat a recent one, and land with the card', () => {
    const rng = makeRng(987654);
    const pick = createTakePicker(CARD_PLAY_SOUND_URLS);
    const heard = Array.from({ length: 1000 }, () => pick(rng));
    expect([...new Set(heard)].sort()).toEqual([...CARD_PLAY_SOUND_URLS].sort());
    heard.forEach((url, i) => expect(heard.slice(Math.max(0, i - 3), i)).not.toContain(url));

    const scheduleSpy = vi.spyOn(soundEngine, 'scheduleFile').mockImplementation(() => {});
    const chosen = soundEngine.playCardLanding(true, rng);
    const [url, options] = scheduleSpy.mock.calls[0];
    expect(url).toBe(chosen);
    expect(options?.delaySec).toBeCloseTo(0.246, 2);
    scheduleSpy.mockRestore();
  });

  it('every sound effect the client can play exists on disk', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const url of [...Object.values(SFX), ...CARD_PLAY_SOUND_URLS, ...DEAL_SOUND_URLS, ...COLLECT_SOUND_URLS]) {
      expect(fs.existsSync(path.join(publicDir, url)), url).toBe(true);
    }
  });

  it('dealing plays one sound per packet, when that packet leaves the deck', () => {
    const scheduleSpy = vi.spyOn(soundEngine, 'scheduleFile').mockImplementation(() => {});
    soundEngine.playDeal(FIRST_DEAL_PACKETS_MS);
    expect(scheduleSpy).toHaveBeenCalledTimes(8);
    [0, 1, 2, 3].forEach((seat) => {
      expect(scheduleSpy.mock.calls[seat][1]?.delaySec).toBeCloseTo(firstDealDelayMs(0, seat) / 1000, 6);
      expect(scheduleSpy.mock.calls[4 + seat][1]?.delaySec).toBeCloseTo(firstDealDelayMs(3, seat) / 1000, 6);
    });
    scheduleSpy.mockRestore();
  });

  it('gathering a trick is the only sound when the turn comes to the viewer', () => {
    const played = vi.spyOn(soundEngine, 'scheduleFile').mockImplementation(() => {});
    const collect = vi.spyOn(soundEngine, 'playCollect').mockImplementation(() => {});
    const audio = createGameAudio();
    const view = {
      roomId: 'R', phase: 'playing', viewerSeat: 0, callouts: [], players: {},
      round: { roundNumber: 1, dealNumber: 1, turnSeat: 0, currentTrickIndex: 3, currentTrick: [], completedTricks: [] },
    } as unknown as Parameters<typeof audio.onState>[0];
    audio.onState(view);
    audio.onMeta({ trickReveal: { sweeping: false } });
    audio.onMeta({ trickReveal: { sweeping: true } });
    expect(collect).toHaveBeenCalledTimes(1);
    audio.onMeta({ trickReveal: null });
    expect(collect).toHaveBeenCalledTimes(1);
    expect(played).not.toHaveBeenCalled();
    played.mockRestore();
    collect.mockRestore();
  });
});

describe('Acceptance #15: Exhaustive Bidding Sub-State Snapshot Matrix', () => {
  function assertOnlySpeakerSeesActions(
    state: MatchState,
    expectedSpeaker: Seat,
    expectedActions: string[]
  ) {
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const view = createClientView(state, s);
      const ctrl = computeTableControlsState(view, { biddingPredetermination: false });
      expect(ctrl.playing.visible).toBe(false);
      if (s === expectedSpeaker) {
        expect(ctrl.bidding.visible).toBe(true);
        expect(ctrl.bidding.isLiveTurn).toBe(true);
        expect(ctrl.bidding.buttons.map((b) => (b.suit ? `${b.action}:${b.suit}` : b.action))).toEqual(
          expectedActions
        );
        expect(ctrl.bidding.buttons.every((b) => b.enabled)).toBe(true);
      } else {
        expect(ctrl.bidding.visible).toBe(false);
        expect(ctrl.bidding.buttons).toEqual([]);
      }
    }
  }

  /**
   * Deals a round, passes R1, has seat 1 bid Hokm2 and seat 2 double+choose open/closed.
   * Returns the state at the Hokm2 buyer's first raise decision (3 suits + Triple).
   */
  function reachHokm2BuyerAfterDouble(
    roomId: string,
    seed: number,
    openChoice: 'hokm_open' | 'hokm_close' = 'hokm_close'
  ): MatchState {
    const state = createMatchState(roomId, makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(state, makeRng(seed));
    state.round!.floorCard = createCard('hearts', '9');
    for (const s of [1, 2, 3, 0] as Seat[]) {
      expect(placeBid(state, s, 'pass').ok).toBe(true);
    }
    expect(placeBid(state, 1, 'hokm2').ok).toBe(true);
    expect(placeBid(state, 2, 'double').ok).toBe(true);
    expect(placeBid(state, 2, openChoice).ok).toBe(true);
    return state;
  }

  it('walks every bidding sub-state and verifies speaker buttons match the rules while all other seats see none', () => {
    // Path A: R1_FRESH (seats 1,2,3,0) -> HOKM_ASK (opponent & partner) -> HOKM_CONFIRM (dealer)
    const sA = createMatchState('snap-A', makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(sA, makeRng(101));
    sA.round!.floorCard = createCard('hearts', 'K');

    // Seat 1 (dealer's right): no Ashkal
    assertOnlySpeakerSeesActions(sA, 1, ['pass', 'hokm', 'sun']);
    expect(placeBid(sA, 1, 'pass').ok).toBe(true);
    // Seat 2 (dealer's partner): no Ashkal
    assertOnlySpeakerSeesActions(sA, 2, ['pass', 'hokm', 'sun']);
    expect(placeBid(sA, 2, 'pass').ok).toBe(true);
    // Seat 3 (dealer-left): has Ashkal
    assertOnlySpeakerSeesActions(sA, 3, ['pass', 'hokm', 'sun', 'ashkal']);
    expect(placeBid(sA, 3, 'pass').ok).toBe(true);
    // Seat 0 (dealer): has Ashkal
    assertOnlySpeakerSeesActions(sA, 0, ['pass', 'hokm', 'sun', 'ashkal']);
    expect(placeBid(sA, 0, 'hokm').ok).toBe(true);

    // HOKM_ASK: seat 1 (opponent -> Double), seat 2 (partner -> no Double),
    // seat 3 (opponent and dealer-left -> Double + Ashkal).
    assertOnlySpeakerSeesActions(sA, 1, ['pass', 'sun', 'double']);
    expect(placeBid(sA, 1, 'pass').ok).toBe(true);
    assertOnlySpeakerSeesActions(sA, 2, ['pass', 'sun']);
    expect(placeBid(sA, 2, 'pass').ok).toBe(true);
    assertOnlySpeakerSeesActions(sA, 3, ['pass', 'sun', 'ashkal', 'double']);
    expect(placeBid(sA, 3, 'pass').ok).toBe(true);

    // HOKM_CONFIRM (required even FOR DEALER): only confirm_hokm + to_sun
    assertOnlySpeakerSeesActions(sA, 0, ['confirm_hokm', 'to_sun']);
    expect(placeBid(sA, 0, 'confirm_hokm').ok).toBe(true);
    expect(sA.phase).toBe('playing');
    // No bidding controls once playing starts
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const ctrl = computeTableControlsState(createClientView(sA, s));
      expect(ctrl.bidding.visible).toBe(false);
      expect(ctrl.bidding.buttons).toEqual([]);
    }

    // Path B: R2_FRESH -> Hokm2 -> HOKM_ASK -> Double -> double_open_choice -> triple -> four -> four_open_choice -> qahwa -> hokm2_suit (doubled, 3 suits only)
    const sB = createMatchState('snap-B', makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(sB, makeRng(202));
    sB.round!.floorCard = createCard('hearts', '10');
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(sB, s, 'pass');

    assertOnlySpeakerSeesActions(sB, 1, ['wala', 'hokm2', 'sun']);
    expect(placeBid(sB, 1, 'hokm2').ok).toBe(true);
    assertOnlySpeakerSeesActions(sB, 2, ['pass', 'sun', 'double']);
    expect(placeBid(sB, 2, 'double').ok).toBe(true);
    assertOnlySpeakerSeesActions(sB, 2, ['hokm_open', 'hokm_close']);
    expect(placeBid(sB, 2, 'hokm_close').ok).toBe(true);
    // Hokm2 after Double: buyer picks one of the 3 non-floor suits or calls Triple. No Pass button.
    assertOnlySpeakerSeesActions(sB, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
      'triple',
    ]);
    expect(placeBid(sB, 1, 'triple').ok).toBe(true);
    assertOnlySpeakerSeesActions(sB, 2, ['four', 'pass']);
    expect(placeBid(sB, 2, 'four').ok).toBe(true);
    assertOnlySpeakerSeesActions(sB, 2, ['hokm_open', 'hokm_close']);
    expect(placeBid(sB, 2, 'hokm_open').ok).toBe(true);
    // Hokm2 after Four: buyer picks the trump at x4 or calls Qahwa. No Pass button.
    assertOnlySpeakerSeesActions(sB, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
      'qahwa',
    ]);
    expect(placeBid(sB, 1, 'qahwa').ok).toBe(true);
    // Doubled Hokm2 suit naming: exact 3 non-floor suits, no to_sun
    assertOnlySpeakerSeesActions(sB, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
    ]);
    expect(placeBid(sB, 1, 'name_suit', 'spades').ok).toBe(true);
    expect(sB.phase).toBe('playing');

    // Path C: Undoubled Hokm2 -> hokm2_suit has 3 suits + to_sun -> buyer ToSun opens no Qablak
    // and settles directly into the Sun double window (>=100 vs <100).
    const sC = createMatchState('snap-C', makeHumanSeatPlayers(), {
      enableDeckCut: false,
      sunDoubleAt100Only: true,
    });
    startMatch(sC, makeRng(303));
    sC.scoreUs = 110;
    sC.scoreThem = 50;
    sC.round!.floorCard = createCard('clubs', '9');
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(sC, s, 'pass');
    expect(placeBid(sC, 1, 'wala').ok).toBe(true);
    expect(placeBid(sC, 2, 'hokm2').ok).toBe(true);
    expect(placeBid(sC, 3, 'pass').ok).toBe(true);
    expect(placeBid(sC, 0, 'pass').ok).toBe(true);
    expect(placeBid(sC, 1, 'pass').ok).toBe(true);
    assertOnlySpeakerSeesActions(sC, 2, [
      'name_suit:spades',
      'name_suit:hearts',
      'name_suit:diamonds',
      'to_sun',
    ]);
    expect(placeBid(sC, 2, 'to_sun').ok).toBe(true);
    // Buyer seat 2 ('us', score 110 >= 100) vs defender ('them', 50 < 100) -> sun_double
    // ToSun by the current buyer does not open a BeforeSun window.
    assertOnlySpeakerSeesActions(sC, 3, ['double', 'pass']);
    expect(placeBid(sC, 3, 'pass').ok).toBe(true);
    assertOnlySpeakerSeesActions(sC, 1, ['double', 'pass']);
  });

  it('Hokm2 after Double: buyer can settle by naming a non-floor suit at x2 (no Pass button)', () => {
    const state = reachHokm2BuyerAfterDouble('snap-D', 404, 'hokm_close');
    assertOnlySpeakerSeesActions(state, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
      'triple',
    ]);
    expect(placeBid(state, 1, 'pass').ok).toBe(false);
    expect(placeBid(state, 1, 'wala').ok).toBe(false);
    // The floor suit (hearts) is never a legal Hokm2 trump.
    expect(placeBid(state, 1, 'name_suit', 'hearts').ok).toBe(false);
    expect(placeBid(state, 1, 'name_suit', 'spades').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.biddingPhase).toBe('settled');
    expect(state.round!.mode).toBe('hokm');
    expect(state.round!.trumpSuit).toBe('spades');
    expect(state.round!.buyerSeat).toBe(1);
    expect(state.round!.hokm2Pending).toBe(false);
    expect(state.round!.doubleLevel).toBe(2);
    expect(state.round!.hokmOpenMode).toBe('closed');
  });

  it('Hokm2 after Four: buyer sees 3 suits + Qahwa (no Pass); naming a suit settles at x4', () => {
    const state = reachHokm2BuyerAfterDouble('snap-E', 505, 'hokm_close');
    expect(placeBid(state, 1, 'triple').ok).toBe(true);
    assertOnlySpeakerSeesActions(state, 2, ['four', 'pass']);
    expect(placeBid(state, 2, 'four').ok).toBe(true);
    assertOnlySpeakerSeesActions(state, 2, ['hokm_open', 'hokm_close']);
    expect(placeBid(state, 2, 'hokm_close').ok).toBe(true);
    assertOnlySpeakerSeesActions(state, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
      'qahwa',
    ]);
    expect(placeBid(state, 1, 'pass').ok).toBe(false);
    expect(placeBid(state, 1, 'name_suit', 'clubs').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.trumpSuit).toBe('clubs');
    expect(state.round!.doubleLevel).toBe(4);
    expect(state.round!.hokmOpenMode).toBe('closed');
  });

  it('Hokm2 after Triple then Four decline: buyer names the suit at x3 open with no ToSun', () => {
    const state = reachHokm2BuyerAfterDouble('snap-F', 606, 'hokm_close');
    expect(placeBid(state, 1, 'triple').ok).toBe(true);
    assertOnlySpeakerSeesActions(state, 2, ['four', 'pass']);
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    assertOnlySpeakerSeesActions(state, 1, [
      'name_suit:spades',
      'name_suit:clubs',
      'name_suit:diamonds',
    ]);
    expect(placeBid(state, 1, 'to_sun').ok).toBe(false);
    expect(placeBid(state, 1, 'pass').ok).toBe(false);
    expect(placeBid(state, 1, 'name_suit', 'diamonds').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.trumpSuit).toBe('diamonds');
    expect(state.round!.doubleLevel).toBe(3);
    expect(state.round!.hokmOpenMode).toBe('open');
  });
});

describe('Acceptance #16: Full 8-Trick (All 32 Card Plays) Per-Card Control Mask Matrix', () => {
  function runFullRoundControlAudit(ruleMode: 'qayd' | 'guided') {
    const state = createMatchState(`audit-${ruleMode}`, makeHumanSeatPlayers(), {
      ruleMode,
      enableDeckCut: false,
    });
    startMatch(state, makeRng(555));
    // Seat 1 bids Hokm, all pass, Seat 1 confirms Hokm -> 8-card Hokm round starts
    expect(placeBid(state, 1, 'hokm').ok).toBe(true);
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    expect(placeBid(state, 3, 'pass').ok).toBe(true);
    expect(placeBid(state, 0, 'pass').ok).toBe(true);
    expect(placeBid(state, 1, 'confirm_hokm').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.mode).toBe('hokm');

    let totalPlays = 0;

    for (let trick = 0; trick < 8; trick++) {
      for (let stepInTrick = 0; stepInTrick < 4; stepInTrick++) {
        const round = state.round!;
        expect(round.currentTrickIndex).toBe(trick);
        expect(round.currentTrick.length).toBe(stepInTrick);

        const activeSeat = round.turnSeat;

        // Assert every seat's control mask before this play (at plays 0, 1, 2, 3 of every trick)
        for (const seat of [0, 1, 2, 3] as Seat[]) {
          const view = createClientView(state, seat);
          const ctrl = computeTableControlsState(view, {
            manualEkkaArmed: false,
          });

          // 1. Never any bidding controls during play
          expect(ctrl.bidding.visible).toBe(false);
          expect(ctrl.bidding.buttons).toEqual([]);
          expect(ctrl.playing.visible).toBe(true);

          // 2. Catch entry: completely hidden in Guided mode; in Free mode enabled iff >= 1 card played
          if (ruleMode === 'guided') {
            expect(ctrl.playing.catchButton.visible).toBe(false);
            expect(ctrl.playing.catchButton.enabled).toBe(false);
          } else {
            expect(ctrl.playing.catchButton.visible).toBe(true);
            expect(ctrl.playing.catchButton.enabled).toBe(totalPlays > 0);
          }

          // 3. Projects button: Trick 1 only before seat has played in Trick 1; hidden Trick 2+
          const seatPlayedInTrick = round.currentTrick.some((p) => p.seat === seat);
          const expectProjects = trick === 0 && !seatPlayedInTrick;
          expect(ctrl.playing.projectsButton.visible).toBe(expectProjects);
          expect(ctrl.playing.projectsButton.enabled).toBe(expectProjects);

          // 4. Sawa button: leading seat only; in Guided >4 cards shows blockedMessageAr & canSubmitNow=false
          const isLead = seat === activeSeat && stepInTrick === 0;
          const handLen = view.round!.myHand.length;
          if (isLead && handLen > 4 && ruleMode === 'guided') {
            expect(ctrl.playing.sawaButton.enabled).toBe(true);
            expect(ctrl.playing.sawaButton.canSubmitNow).toBe(false);
            expect(ctrl.playing.sawaButton.blockedMessageAr).toBe(SAWA_MAX_CARDS_ERROR_AR);
          } else if (isLead && ruleMode === 'qayd') {
            expect(ctrl.playing.sawaButton.enabled).toBe(true);
            expect(ctrl.playing.sawaButton.canSubmitNow).toBe(true);
            expect(ctrl.playing.sawaButton.blockedMessageAr).toBeNull();
          } else if (!isLead) {
            expect(ctrl.playing.sawaButton.enabled).toBe(false);
            expect(ctrl.playing.sawaButton.canSubmitNow).toBe(false);
          }

          // 5. Ekka (Hokm): Guided is fully automatic (no button); Free has the manual button only, enabled on lead unless only plain Aces are left
          const hasCards = handLen > 0;
          if (hasCards) {
            if (ruleMode === 'guided') {
              expect(ctrl.playing.manualEkka.visible).toBe(false);
            } else {
              expect(ctrl.playing.manualEkka.visible).toBe(true);
              const hasEkkaCard = view.round!.myHand.some((c) => c.rank !== 'A' || c.suit === round.trumpSuit);
              expect(ctrl.playing.manualEkka.enabled).toBe(isLead && hasEkkaCard);
            }
          }

          // 6. Hand playability: only activeSeat can play; Free never dims cards
          expect(ctrl.hand.canPlayCardNow).toBe(seat === activeSeat);
          if (ruleMode === 'qayd') {
            expect(ctrl.hand.dimmedCardIds).toEqual([]);
          }
        }

        // Play a legal card for activeSeat
        const activeView = createClientView(state, activeSeat);
        const cardIdToPlay =
          ruleMode === 'guided'
            ? activeView.round!.legalCardIds[0]
            : activeView.round!.myHand[0].id;
        const playRes = playCard(state, activeSeat, cardIdToPlay);
        expect(playRes.ok).toBe(true);
        totalPlays += 1;
      }
    }

    expect(totalPlays).toBe(32);
    expect(state.phase).toBe('round_over');

    // After Trick 8 (`round_over`): no stale play/catch/sawa/ekka/projects/bidding controls
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      const endCtrl = computeTableControlsState(createClientView(state, seat));
      expect(endCtrl.bidding.visible).toBe(false);
      expect(endCtrl.playing.visible).toBe(false);
      expect(endCtrl.playing.catchButton.visible).toBe(false);
      expect(endCtrl.playing.projectsButton.visible).toBe(false);
      expect(endCtrl.playing.sawaButton.visible).toBe(false);
      expect(endCtrl.playing.manualEkka.visible).toBe(false);
      expect(endCtrl.hand.canPlayCardNow).toBe(false);
    }
  }

  it('audits all 32 plays across all 4 seats in Free (qayd) mode', () => {
    runFullRoundControlAudit('qayd');
  });

  it('audits all 32 plays across all 4 seats in Guided (limited) mode', () => {
    runFullRoundControlAudit('guided');
  });
});

describe('Acceptance #17 & #18: Predetermination Safety, Sawa >4 Non-Emit, and Auto-Ekka != AFK', () => {
  it('bidding predetermination never fires invalid actions and never skips Qablak, Hokm confirm, or doubling ladder', () => {
    const state = createMatchState('predet-guard', makeHumanSeatPlayers(), {
      enableDeckCut: false,
    });
    startMatch(state, makeRng(777));

    // Seat 2 pre-selects `hokm` while waiting in R1_FRESH
    const preCtrl = computeTableControlsState(createClientView(state, 2), {
      biddingPredetermination: true,
    });
    expect(preCtrl.bidding.visible).toBe(true);
    expect(preCtrl.bidding.isPreSelectionMode).toBe(true);

    // Seat 1 bids Hokm -> state moves to HOKM_ASK. Seat 2's planned R1 `hokm` must be rejected
    expect(placeBid(state, 1, 'hokm').ok).toBe(true);
    expect(
      isPlannedBidStillValid(createClientView(state, 2), {
        biddingPhase: 'r1_fresh',
        action: 'hokm',
      })
    ).toBe(false);

    // Seat 2 overrides with Sun -> Qablak window opens for seat 1. Predetermination must not skip Qablak
    expect(placeBid(state, 2, 'sun').ok).toBe(true);
    expect(state.round!.biddingPhase).toBe('qablak');
    expect(
      isPlannedBidStillValid(createClientView(state, 1), {
        biddingPhase: 'r1_fresh',
        action: 'pass',
      })
    ).toBe(false);
    // The eligible Qablak seat only sees BeforeToSun + Pass in this window.
    const qablakCtrl = computeTableControlsState(createClientView(state, 1));
    expect(qablakCtrl.bidding.buttons.map((b) => b.action)).toEqual(['qablak', 'pass']);
    // Non-speakers in Qablak see no pre-selection menu even with biddingPredetermination: true
    const otherInQablak = computeTableControlsState(createClientView(state, 3), {
      biddingPredetermination: true,
    });
    expect(otherInQablak.bidding.visible).toBe(false);

    // Check Hokm Confirm & Doubling Ladder: predetermination never fires in confirm or doubling
    const s2 = createMatchState('predet-confirm', makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(s2, makeRng(888));
    placeBid(s2, 1, 'hokm');
    placeBid(s2, 2, 'pass');
    placeBid(s2, 3, 'pass');
    placeBid(s2, 0, 'pass');
    expect(s2.round!.biddingPhase).toBe('hokm_confirm');
    expect(
      isPlannedBidStillValid(createClientView(s2, 1), {
        biddingPhase: 'r1_fresh',
        action: 'hokm',
      })
    ).toBe(false);
  });

  it('shows nothing to press while a كاشو calls itself, and both choices over a partner', () => {
    const start = () => {
      const state = createMatchState('kasho', makeHumanSeatPlayers(), { enableDeckCut: false });
      startMatch(state, makeRng(901));
      for (const seat of [2, 3] as const) {
        state.round!.hands[seat] = [createCard('spades', '7'), createCard('spades', '8'), createCard('hearts', '9'), createCard('clubs', '7'), createCard('clubs', '8')];
      }
      return state;
    };
    for (const buy of ['sun', 'hokm'] as const) {
      const state = start();
      placeBid(state, 1, buy);
      const mine = computeTableControlsState(createClientView(state, 2), { biddingPredetermination: true }).bidding;
      expect([mine.visible, mine.isLiveTurn, mine.isPreSelectionMode]).toEqual([false, false, false]);
    }
    const state = start();
    state.round!.hands[2] = [createCard('spades', 'A'), ...state.round!.hands[2].slice(1)];
    placeBid(state, 1, 'sun');
    const mate = computeTableControlsState(createClientView(state, 3), {}).bidding;
    expect(mate.buttons.map((b) => [b.action, b.enabled])).toEqual([['pass', true], ['kasho', true]]);
  });

  it('only Pass can be chosen early on a live Hokm or Sun double, and the bid row never empties', () => {
    const state = createMatchState('early-pass', makeHumanSeatPlayers(), { enableDeckCut: false });
    startMatch(state, makeRng(901));
    placeBid(state, 1, 'hokm');
    const view = createClientView(state, 0);
    const waiting = computeTableControlsState(view, { biddingPredetermination: true }).bidding;
    expect(waiting.isPreSelectionMode).toBe(true);
    expect(waiting.buttons.filter((b) => b.enabled).map((b) => b.action)).toEqual(['pass']);

    placeBid(state, 2, 'pass');
    placeBid(state, 3, 'pass');
    const live = createClientView(state, 0);
    expect(isPlannedBidStillValid(live, { biddingPhase: 'hokm_ask', action: 'pass' })).toBe(true);
    expect(isPlannedBidStillValid(live, { biddingPhase: 'hokm_ask', action: 'sun' })).toBe(false);

    // Seat 2 already answered: nothing to choose, but the dimmed row is still there.
    const spoken = computeTableControlsState(createClientView(state, 2), {
      biddingPredetermination: true,
    }).bidding;
    expect(spoken.visible).toBe(false);
    expect(spoken.restingButtons.map((b) => [b.action, b.enabled])).toEqual([
      ['pass', false],
      ['hokm', false],
      ['sun', false],
    ]);

    const sunDouble = createClientView(state, 3);
    sunDouble.round!.biddingPhase = 'sun_double';
    sunDouble.round!.buyerTeam = 'us';
    sunDouble.round!.doublePassedSeats = [];
    sunDouble.round!.allowedBidding = { actions: [], suits: [] };
    const enabled = (v: typeof sunDouble) =>
      computeTableControlsState(v, { biddingPredetermination: true })
        .bidding.buttons.filter((b) => b.enabled)
        .map((b) => b.action);
    expect(enabled(sunDouble)).toEqual(['pass']);
    sunDouble.round!.buyerTeam = 'them';
    expect(enabled(sunDouble)).toEqual([]);
  });

  it('predetermination menu hides Ashkal on an Ace floor (isAshkalAvailable helper)', () => {
    const aceState = createMatchState('predet-ace-floor', makeHumanSeatPlayers(), {
      enableDeckCut: false,
    });
    startMatch(aceState, makeRng(779));
    aceState.round!.floorCard = createCard('spades', 'A');
    const aceCtrl = computeTableControlsState(createClientView(aceState, 0), {
      biddingPredetermination: true,
    });
    expect(aceCtrl.bidding.visible).toBe(true);
    expect(aceCtrl.bidding.buttons.map((b) => b.action)).not.toContain('ashkal');

    const normalState = createMatchState('predet-normal-floor', makeHumanSeatPlayers(), {
      enableDeckCut: false,
    });
    startMatch(normalState, makeRng(780));
    normalState.round!.floorCard = createCard('spades', '7');
    const normalCtrl = computeTableControlsState(createClientView(normalState, 0), {
      biddingPredetermination: true,
    });
    expect(normalCtrl.bidding.buttons.map((b) => b.action)).toContain('ashkal');
  });

  it('Sawa with >4 cards is blocked with the exact localized error in Limited mode only', () => {
    const state = createMatchState('sawa-ekka-check', makeHumanSeatPlayers(), {
      ruleMode: 'guided',
      enableDeckCut: false,
    });
    startMatch(state, makeRng(444));
    placeBid(state, 1, 'hokm');
    placeBid(state, 2, 'pass');
    placeBid(state, 3, 'pass');
    placeBid(state, 0, 'pass');
    placeBid(state, 1, 'confirm_hokm');

    // Trick 1 lead (seat 1 holds 8 cards > 4)
    const viewLead8 = createClientView(state, 1);
    let emittedSawa = 0;
    let notifiedMsg: string | null = null;
    const ctrl8 = computeTableControlsState(viewLead8);
    expect(ctrl8.playing.sawaButton.enabled).toBe(true);
    expect(ctrl8.playing.sawaButton.canSubmitNow).toBe(false);
    expect(ctrl8.playing.sawaButton.blockedMessageAr).toBe(SAWA_MAX_CARDS_ERROR_AR);

    // Simulate BottomDock's handleSawaButtonClick logic
    if (ctrl8.playing.sawaButton.blockedMessageAr) {
      notifiedMsg = ctrl8.playing.sawaButton.blockedMessageAr;
    } else if (ctrl8.playing.sawaButton.canSubmitNow) {
      emittedSawa += 1;
    }
    expect(notifiedMsg).toBe(SAWA_MAX_CARDS_ERROR_AR);
    expect(emittedSawa).toBe(0);

    // Free mode: any number of cards
    state.settings.ruleMode = 'qayd';
    expect(computeTableControlsState(createClientView(state, 1)).playing.sawaButton).toMatchObject({
      enabled: true,
      canSubmitNow: true,
      blockedMessageAr: null,
    });

    // Static guard: BottomDock & GameTable must never route play controls to `toggle_auto_play`
    const dockSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'table', 'BottomDock.tsx'),
      'utf8'
    );
    expect(dockSrc).not.toContain('toggle_auto_play');
    expect(dockSrc).not.toContain('onToggleAutoPlay');
  });

  it('partner sees Sun (and Ashkal if eligible) when friend bids Hokm; no Eastern Arabic-Indic digits in client UI source', () => {
    const state = createMatchState('partner-hokm-ui', makeHumanSeatPlayers(), {
      enableDeckCut: false,
    });
    startMatch(state, makeRng(555));
    // Dealer = 0 (partner of seat 2, Ashkal-eligible). Seat 1 passes, Seat 2 (friend) bids hokm, Seat 3 passes.
    placeBid(state, 1, 'pass');
    placeBid(state, 2, 'hokm');
    placeBid(state, 3, 'pass');
    const partnerEligibleCtrl = computeTableControlsState(createClientView(state, 0));
    expect(partnerEligibleCtrl.bidding.visible).toBe(true);
    expect(partnerEligibleCtrl.bidding.isLiveTurn).toBe(true);
    expect(partnerEligibleCtrl.bidding.buttons.map((b) => b.labelAr)).toEqual([
      'بس',
      'صن',
      'أشكل',
    ]);

    // When seat 1 (not Ashkal-eligible) bids hokm, partner seat 3 (dealer-left, Ashkal-eligible) sees Sun+Ashkal;
    // when seat 0 (dealer) bids hokm, partner seat 2 (not Ashkal-eligible) sees Sun (no Ashkal, no Double).
    const stateNonAshkal = createMatchState('partner-hokm-non-ashkal', makeHumanSeatPlayers(), {
      enableDeckCut: false,
    });
    startMatch(stateNonAshkal, makeRng(556));
    placeBid(stateNonAshkal, 1, 'pass');
    placeBid(stateNonAshkal, 2, 'pass');
    placeBid(stateNonAshkal, 3, 'pass');
    placeBid(stateNonAshkal, 0, 'hokm');
    placeBid(stateNonAshkal, 1, 'pass');
    const partnerNonAshkalCtrl = computeTableControlsState(createClientView(stateNonAshkal, 2));
    expect(partnerNonAshkalCtrl.bidding.buttons.map((b) => b.labelAr)).toEqual(['بس', 'صن']);

    // Guard: zero Eastern Arabic-Indic (٠-٩) or Extended Arabic-Indic (۰-۹) digits anywhere in client/src
    const srcRoot = path.resolve(process.cwd(), 'src');
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__') continue;
          out.push(...walk(full));
        } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    };
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      const content = fs.readFileSync(file, 'utf8');
      if (/[\u0660-\u0669\u06F0-\u06F9]/.test(content)) {
        offenders.push(path.relative(srcRoot, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
