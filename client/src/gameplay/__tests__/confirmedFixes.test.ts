import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createCard,
  createMatchState,
  createZeroProjectCounts,
  type ClientMatchView,
  type Seat,
} from '@kammelhom/engine';
import {
  BALOOT_VOICE_ACTORS,
  BALOOT_VOICE_CLIPS,
  assignMatchVoiceActors,
  getVoiceClipUrl,
} from '../../audio/voiceActors';
import {
  createEmptyProjectCounts,
  getOrderedProjectTypes,
  getTotalSelectedProjects,
  incrementProjectSelection,
} from '../projectSelection';
import {
  buildCatchPayload,
  computeCatchButtonsState,
} from '../qaydState';
import { computeSawaState } from '../sawaState';

function makeMockMatch(overrides?: {
  phase?: ClientMatchView['phase'];
  ruleMode?: 'qayd' | 'guided';
  mode?: 'sun' | 'hokm';
  turnSeat?: Seat;
  viewerSeat?: Seat;
  currentTrickLen?: number;
  completedTricksLen?: number;
  canClaimSawaNow?: boolean;
  canDeclareEkkaNow?: boolean;
  pendingSawaSeat?: Seat | null;
}): ClientMatchView {
  const viewerSeat = overrides?.viewerSeat ?? 0;
  const currentTrick = Array.from({ length: overrides?.currentTrickLen ?? 0 }, (_, i) => ({
    seat: (i % 4) as Seat,
    card: { id: `A-spades-${i}`, suit: 'spades' as const, rank: 'A' as const },
  }));
  const completedTricks = Array.from({ length: overrides?.completedTricksLen ?? 0 }, (_, i) => ({
    index: i,
    leadSeat: 0 as Seat,
    plays: [],
    winnerSeat: 0 as Seat,
    abnat: 0,
  }));

  const players: ClientMatchView['players'] = {
    0: { seat: 0, id: 'p0', name: 'أبو محمد', isBot: false, connected: true },
    1: { seat: 1, id: 'p1', name: 'سلمان', isBot: true, connected: true },
    2: { seat: 2, id: 'p2', name: 'أبو سعد', isBot: true, connected: true },
    3: { seat: 3, id: 'p3', name: 'خالد', isBot: true, connected: true },
  };
  const state = createMatchState('TEST-1001', players, {
    ruleMode: overrides?.ruleMode ?? 'qayd',
    enableDeckCut: false,
  });
  const mode = overrides?.mode ?? 'hokm';
  const pendingSawaSeat = overrides?.pendingSawaSeat ?? null;

  return {
    roomId: state.roomId,
    phase: overrides?.phase ?? 'playing',
    settings: {
      ...state.settings,
      ruleMode: overrides?.ruleMode ?? 'qayd',
      enableDeckCut: false,
    },
    players: state.players,
    scoreUs: 0,
    scoreThem: 0,
    winnerTeam: null,
    history: [],
    callouts: [],
    viewerSeat,
    round: {
      roundNumber: 1,
      dealNumber: 1,
      dealerSeat: 0,
      biddingPhase: 'settled',
      biddingRound: 1,
      r1FreshCount: 4,
      r2FreshCount: 0,
      hokmBidderSeat: 0,
      hokmAskQueue: [],
      hokm2Pending: false,
      qablakPending: null,
      allowedBidding: { actions: [], suits: [] },
      turnSeat: overrides?.turnSeat ?? 0,
      floorCard: { id: 'K-hearts', suit: 'hearts', rank: 'K' },
      mode,
      trumpSuit: mode === 'hokm' ? 'hearts' : null,
      buyerSeat: 0,
      buyerTeam: 'us',
      ashkalUsed: false,
      tentativeHokmSeat: null,
      tentativeHokmSuit: null,
      bids: [],
      doubleLevel: 1,
      hokmOpenMode: 'open',
      doublerSeat: null,
      doubleTurnSeat: null,
      doublePassedSeats: [],
      awaitingOpenClosedChoice: false,
      trumpBroken: false,
      myHand: [{ id: 'A-hearts', suit: 'hearts', rank: 'A' }],
      handCounts: { 0: 8, 1: 8, 2: 8, 3: 8 },
      legalCardIds: ['A-hearts'],
      announcedProjectCounts: {
        0: createZeroProjectCounts(),
        1: createZeroProjectCounts(),
        2: createZeroProjectCounts(),
        3: createZeroProjectCounts(),
      },
      declaredProjects: { 0: [], 1: [], 2: [], 3: [] },
      projectsResolved: false,
      winningProjects: [],
      winningProjectsTeam: null,
      placedProjectSeats: [],
      placedProjectsBySeat: {},
      balootHolderSeat: null,
      balootDeclaredCount: 0,
      currentTrickIndex: completedTricks.length,
      currentTrickLead: 0,
      currentTrick,
      completedTricks,
      lastCompletedTrick: null,
      awaitingLastTrickFinalize: false,
      pendingSawa:
        pendingSawaSeat !== null
          ? { seat: pendingSawaSeat, calledAt: Date.now(), deadlineAt: Date.now() + 8000 }
          : null,
      canClaimSawaNow: overrides?.canClaimSawaNow ?? false,
      canDeclareEkkaNow: overrides?.canDeclareEkkaNow ?? false,
      qaydSession: null,
      qaydResult: null,
      revealedHands: {},
      summary: null,
    },
  };
}

describe('1. Voices', () => {
  it('defines 8 voices with 27 clips each (216 total)', () => {
    expect([...BALOOT_VOICE_ACTORS]).toEqual([
      'voice-1',
      'voice-2',
      'voice-3',
      'voice-4',
      'voice-5',
      'voice-6',
      'voice-7',
      'voice-8',
    ]);
    expect(BALOOT_VOICE_CLIPS).toHaveLength(27);
    expect(BALOOT_VOICE_ACTORS.length * BALOOT_VOICE_CLIPS.length).toBe(216);
  });

  // Voice clips are recorded locally and are not in the repository.
  const voicesDir = path.resolve(process.cwd(), 'public', 'assets', 'audio', 'voices');
  it.runIf(fs.existsSync(voicesDir))('has every voice clip on disk', () => {
    const dirs = fs
      .readdirSync(voicesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    expect(dirs.sort()).toEqual([...BALOOT_VOICE_ACTORS].sort());

    let verifiedFiles = 0;
    for (const actor of BALOOT_VOICE_ACTORS) {
      for (const clip of BALOOT_VOICE_CLIPS) {
        const url = getVoiceClipUrl(actor, clip);
        expect(url).toBe(`assets/audio/voices/${actor}/${clip}.m4a?v=2`);
        const diskPath = path.join(voicesDir, actor, `${clip}.m4a`);
        expect(fs.existsSync(diskPath)).toBe(true);
        verifiedFiles += 1;
      }
    }
    expect(verifiedFiles).toBe(216);
  });

  it('assigns 4 different voices per match deterministically without mixing', () => {
    const a1 = assignMatchVoiceActors('ROOM-8842');
    const a2 = assignMatchVoiceActors('ROOM-8842');
    expect(a1).toEqual(a2);
    expect(new Set(Object.values(a1)).size).toBe(4);
  });
});

describe('2. Exact Three-Button Qayd Catching Panel State Machine', () => {
  it('enables Wrong Sawa only during sawa_pending called by an opponent', () => {
    const noSawa = computeCatchButtonsState(makeMockMatch({ currentTrickLen: 1 }));
    expect(noSawa.wrongSawaEnabled).toBe(false);

    // Partner (seat 2, same team as viewer seat 0) called Sawa -> stays disabled
    const partnerSawa = computeCatchButtonsState(
      makeMockMatch({ phase: 'sawa_pending', pendingSawaSeat: 2 })
    );
    expect(partnerSawa.wrongSawaEnabled).toBe(false);

    // Opponent (seat 1) called Sawa -> enabled
    const oppSawa = computeCatchButtonsState(
      makeMockMatch({ phase: 'sawa_pending', pendingSawaSeat: 1 })
    );
    expect(oppSawa.wrongSawaEnabled).toBe(true);
  });

  it('restricts Wrong Ekka to Hokm Free mode (`qayd`) once cards are in play', () => {
    const sunState = computeCatchButtonsState(
      makeMockMatch({ mode: 'sun', ruleMode: 'qayd', currentTrickLen: 1 })
    );
    expect(sunState.wrongEkkaVisible).toBe(false);
    expect(sunState.wrongEkkaEnabled).toBe(false);

    const hokmQayd = computeCatchButtonsState(
      makeMockMatch({ mode: 'hokm', ruleMode: 'qayd', currentTrickLen: 1 })
    );
    expect(hokmQayd.wrongEkkaVisible).toBe(true);
    expect(hokmQayd.wrongEkkaEnabled).toBe(true);

    const hokmGuided = computeCatchButtonsState(
      makeMockMatch({ mode: 'hokm', ruleMode: 'guided', currentTrickLen: 1 })
    );
    expect(hokmGuided.wrongEkkaVisible).toBe(true);
    expect(hokmGuided.wrongEkkaEnabled).toBe(false);
  });

  it('dispatches clean payloads for open_cards, wrong_sawa, and wrong_ekka', () => {
    expect(buildCatchPayload('open_cards')).toEqual({
      kind: 'open_cards',
      cheatingData: null,
    });
    expect(buildCatchPayload('wrong_sawa').cheatingData).toEqual({
      predefined: 'wrong_sawa',
    });
    expect(buildCatchPayload('wrong_ekka').cheatingData).toEqual({
      predefined: 'wrong_ekka',
    });
  });
});

describe('4. Blind Counter-Based Project Selection (Zero Hints, No 400 in Hokm, Cap 2)', () => {
  it('orders Sun L->R as 400, 100, 50, Sira and hides 400 in Hokm', () => {
    expect(getOrderedProjectTypes('sun')).toEqual(['400', '100', '50', 'sira']);
    expect(getOrderedProjectTypes('hokm')).toEqual(['100', '50', 'sira']);
  });

  it('cycles blind project counters freely up to max 2 total and blocks 400 in Hokm', () => {
    let counts = createEmptyProjectCounts();
    counts = incrementProjectSelection(counts, 'sira', 'sun');
    expect(counts.sira).toBe(1);

    counts = incrementProjectSelection(counts, 'sira', 'sun');
    expect(counts.sira).toBe(2);
    expect(getTotalSelectedProjects(counts)).toBe(2);

    // At global cap (2), trying to add a 50 does not exceed 2
    counts = incrementProjectSelection(counts, '50', 'sun');
    expect(counts['50']).toBe(0);

    // Cycling sira past 2 resets back to 0 cleanly
    counts = incrementProjectSelection(counts, 'sira', 'sun');
    expect(counts.sira).toBe(0);

    // 400 is allowed once in Sun, blocked in Hokm
    const sun400 = incrementProjectSelection(createEmptyProjectCounts(), '400', 'sun');
    expect(sun400['400']).toBe(1);
    const hokm400 = incrementProjectSelection(createEmptyProjectCounts(), '400', 'hokm');
    expect(hokm400['400']).toBe(0);
  });
});

describe('5. Separated Standard vs. Special/Fire Sawa State', () => {
  it('enables standard Sawa only on viewer turn with empty floor and engine claimable', () => {
    const blockedByFloor = computeSawaState(
      makeMockMatch({ turnSeat: 0, currentTrickLen: 1, canClaimSawaNow: true })
    );
    expect(blockedByFloor.canUseStandardSawa).toBe(false);
    expect(blockedByFloor.canUseSpecialSawa).toBe(false);

    const ready = computeSawaState(
      makeMockMatch({ turnSeat: 0, currentTrickLen: 0, canClaimSawaNow: true })
    );
    expect(ready.canUseStandardSawa).toBe(true);
    expect(ready.canUseSpecialSawa).toBe(false);
    expect(ready.specialSawaSupported).toBe(false);
  });

  it('blocks Sawa with more than 4 cards in Limited mode only', () => {
    const withHand = (ruleMode: 'qayd' | 'guided') => {
      const match = makeMockMatch({ ruleMode, turnSeat: 0, currentTrickLen: 0, canClaimSawaNow: ruleMode === 'qayd' });
      match.round!.myHand = (['7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const).map((r) => createCard('spades', r));
      return computeSawaState(match);
    };
    expect(withHand('qayd')).toMatchObject({ canUseStandardSawa: true, tooManyCardsBlocked: false, blockedMessageAr: null });
    expect(withHand('guided')).toMatchObject({ canUseStandardSawa: false, tooManyCardsBlocked: true });
  });

  it('keeps unsupported or unaffordable Special/Fire Sawa disabled instead of falling back', () => {
    const unaffordable = computeSawaState(
      makeMockMatch({ turnSeat: 0, currentTrickLen: 0, canClaimSawaNow: false }),
      {
        isFireModeActive: true,
        specialSawaSupported: true,
        userAces: 5,
        effectivePrice: 20,
      }
    );
    expect(unaffordable.canUseStandardSawa).toBe(false);
    expect(unaffordable.canAffordSpecialSawa).toBe(false);
    expect(unaffordable.canUseSpecialSawa).toBe(false);
  });
});
