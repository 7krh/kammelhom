import {
  BidActionType,
  EMOTES,
  Emote,
  MatchState,
  Seat,
  SeatPlayer,
  acceptPendingSawa,
  canClaimSawa,
  chooseBotAction,
  claimSawa,
  createClientView,
  createMatchState,
  declareProjects,
  finalizePendingLastTrick,
  finishKasho,
  getAllowedBidActions,
  openQayd,
  placeBid,
  placeDoubleAction,
  playCard,
  proceedAfterRound,
  startMatch,
  submitQaydClaim,
} from '@kammelhom/engine';
import { soundEngine, type PressSound } from '../audio/sounds';

/** A recorded run of the real rules: every state in order, played back at the server's pace. */
export type Snap = MatchState;
export interface Scenario {
  id: string;
  label: string;
  group: string;
  /** Sounds worth judging here. */
  slots: string[];
  record: () => { snaps: Snap[]; myTurnSec?: number; chat?: boolean };
  /** Sounds of the player's own fingers, heard over the last state: [seconds, sound]. */
  presses?: [at: number, play: () => void][];
}

const NAMES = ['أنت', 'أبو فهد', 'أبو ناصر', 'أبو صقر'];
const clone = (s: MatchState): Snap => structuredClone(s);

function newMatch(): MatchState {
  const players = Object.fromEntries(
    ([0, 1, 2, 3] as Seat[]).map((seat): [Seat, SeatPlayer] => [
      seat, { seat, id: `lab-${seat}`, name: NAMES[seat], isBot: seat !== 0, connected: true, avatarUrl: ['', 'assets/faces/abu-fahad.svg', 'assets/faces/abu-nasser.svg', 'assets/faces/abu-saqr.svg'][seat] || undefined },
    ])
  ) as Record<Seat, SeatPlayer>;
  const state = createMatchState('LAB', players, { ruleMode: 'qayd' });
  startMatch(state);
  return state;
}

type Policy = (actions: BidActionType[], state: MatchState, seat: Seat) => BidActionType | undefined;

/** One move by whoever's turn it is. `policy` can steer the bidding; otherwise the game's own bots decide. */
function step(state: MatchState, policy?: Policy): boolean {
  const r = state.round!;
  if (r.awaitingLastTrickFinalize) return finalizePendingLastTrick(state).ok;
  if (state.phase === 'kasho') return finishKasho(state).ok;
  if (state.phase === 'sawa_pending') return acceptPendingSawa(state).ok;
  if (state.phase === 'round_over' || state.phase.startsWith('qayd')) return false;
  const seat = state.phase === 'doubling' ? (r.doubleTurnSeat ?? r.turnSeat) : r.turnSeat;
  if (state.phase !== 'playing') {
    const allowed = getAllowedBidActions(state, seat);
    const wanted = policy?.(allowed.actions, state, seat);
    if (wanted) return placeBid(state, seat, wanted, wanted === 'name_suit' ? allowed.suits[0] : undefined).ok;
  }
  const d = chooseBotAction(state, seat);
  switch (d.kind) {
    case 'bid': return placeBid(state, seat, d.action, d.suit).ok;
    case 'double': return placeDoubleAction(state, seat, d.action, d.openMode).ok;
    case 'declare_projects': return declareProjects(state, seat).ok;
    case 'sawa': return claimSawa(state, seat).ok;
    case 'play': return playCard(state, seat, d.cardId, { declareEkka: d.declareEkka, deferLastTrickFinalize: true }).ok;
    default: return false;
  }
}

function runMatch(until: (s: Snap, prev: Snap) => boolean, policy?: Policy): Snap[] | null {
  const state = newMatch();
  const snaps = [clone(state)];
  for (let i = 0; i < 120; i++) {
    if (!step(state, policy)) return null;
    snaps.push(clone(state));
    if (until(snaps[snaps.length - 1], snaps[snaps.length - 2])) return snaps;
  }
  return null;
}

/** Plays whole bot matches until the wanted moment really happens. */
function find(until: (s: Snap, prev: Snap) => boolean, policy?: Policy): Snap[] {
  for (let i = 0; i < 1500; i++) {
    const hit = runMatch(until, policy);
    if (hit) return hit;
  }
  throw new Error('That moment did not come up. Press it again.');
}

const played = (s: Snap) => (s.round ? s.round.completedTricks.length * 4 + s.round.currentTrick.length : 0);
const said = (kind: string) => (s: Snap, prev: Snap) =>
  s.callouts.some((x) => x.kind === kind && !prev.callouts.some((p) => p.id === x.id));
const prefer = (...order: BidActionType[]): Policy => (actions) => order.find((a) => actions.includes(a));
const lastOf = (n: number, snaps: Snap[]) => ({ snaps: snaps.slice(-n) });
const wonRound = (us: boolean, outcome?: string) => (s: Snap) => {
  const sum = s.round?.summary;
  if (s.phase !== 'round_over' || !sum) return false;
  if (outcome ? sum.outcome !== outcome : sum.outcome === 'kaboot' || sum.outcome === 'sawa') return false;
  return us ? sum.pointsUs > sum.pointsThem : sum.pointsThem > sum.pointsUs;
};

/** A round decided by playing all eight tricks, not through Sawa. */
const playedOut = (us: boolean, outcome?: string) => (s: Snap, prev: Snap) =>
  wonRound(us, outcome)(s) && Boolean(prev.round?.awaitingLastTrickFinalize);

function matchEnd(weWin: boolean) {
  const snaps = find(playedOut(weWin)).slice(-3);
  const end = clone(snaps[snaps.length - 1]);
  end.scoreUs = weWin ? 160 : 98;
  end.scoreThem = weWin ? 98 : 160;
  proceedAfterRound(end);
  return { snaps: [...snaps, end] };
}

function qayd(right: boolean) {
  for (let tries = 0; tries < 1500; tries++) {
    const snaps = runMatch((s) => s.phase === 'playing' && s.round!.currentTrickIndex >= 1 &&
      s.round!.turnSeat % 2 === 1 && s.round!.currentTrick.length > 0 && s.round!.currentTrick.length < 3);
    if (!snaps) continue;
    const before = snaps[snaps.length - 1];
    const seat = before.round!.turnSeat;
    for (const card of before.round!.hands[seat]) {
      const s = clone(before);
      const had = s.round!.violations.length;
      if (!playCard(s, seat, card.id, { deferLastTrickFinalize: true }).ok) continue;
      const v = s.round!.violations[had];
      if (Boolean(v) !== right || (right && !v.requiredCards.length)) continue;
      const cheat = clone(s);
      openQayd(s, 0);
      const open = clone(s);
      submitQaydClaim(s, 0, {
        offenderSeat: seat, trickIndex: before.round!.currentTrickIndex, playedCardId: card.id,
        violationType: v?.type, proofCardId: v?.requiredCards[0]?.id,
      });
      if (s.round!.qaydResult?.valid !== right) continue;
      return { snaps: [before, cheat, open, clone(s)] };
    }
  }
  throw new Error('That moment did not come up. Press it again.');
}

const allPass = prefer('pass', 'wala');
const CARDS = ['cards', 'collect'];
const BIDDING = ['deal', 'floor-flip', 'ui-tap'];
const quiet = () => lastOf(1, find((s) => played(s) === 5));
const press = (at: number, sound: PressSound): [number, () => void] => [at, () => soundEngine.playPress(sound)];
const lift = (at: number): [number, () => void] => [at, () => soundEngine.playCardSelect()];

/** A sound without a moment of its own, over a quiet table. */
const alone = (id: string, label: string, play: () => void, seconds = 1): Scenario => ({
  id, label, group: id.startsWith('emote') ? 'Emotes' : 'Small sounds', slots: [id], record: quiet, presses: [[0, play], [seconds, () => {}]],
});
const emote = (kind: Emote['sound'], label: string) =>
  alone(`emote-${kind}`, label, () => soundEngine.playEmote(EMOTES.find((e) => e.sound === kind)!.id));

export const SCENARIOS: Scenario[] = [
  { id: 'start', group: 'Bidding', label: 'Match starts, first deal', slots: ['deal', 'floor-flip'],
    record: () => ({ snaps: [clone(newMatch())] }) },
  { id: 'pass', group: 'Bidding', label: 'Everyone passes, both rounds', slots: BIDDING,
    record: () => ({ snaps: find((s, p) => s.round!.dealNumber > p.round!.dealNumber, allPass) }) },
  { id: 'sun', group: 'Bidding', label: 'Someone buys صن', slots: ['bid-sun', ...BIDDING],
    record: () => ({ snaps: find((s) => played(s) === 2, (a, s) => s.round!.bids.length > 0 && a.includes('sun') ? 'sun' : allPass(a, s, 0)) }) },
  { id: 'hokm', group: 'Bidding', label: 'Someone buys حكم', slots: ['bid-hokm', ...BIDDING],
    record: () => ({ snaps: find((s) => played(s) === 2 && s.round!.mode === 'hokm', prefer('confirm_hokm', 'hokm', 'pass', 'wala')) }) },
  { id: 'hokm2', group: 'Bidding', label: 'حكم ثاني', slots: BIDDING,
    record: () => ({ snaps: find((s) => played(s) === 1 && s.round!.mode === 'hokm', (a, s) =>
      s.round!.biddingRound === 1 && a.includes('pass') ? 'pass' : prefer('name_suit', 'confirm_hokm', 'hokm2', 'wala', 'pass')(a, s, 0)) }) },
  { id: 'qahwa', group: 'Bidding', label: 'دبل up to قهوة', slots: ['bid-double', 'bid-triple', 'bid-four', 'bid-qahwa', 'deal'],
    record: () => ({ snaps: find((s) => played(s) === 1 && s.round!.doubleLevel === 'gahwa',
      prefer('qahwa', 'four', 'triple', 'double', 'hokm_open', 'confirm_hokm', 'hokm', 'pass', 'wala')).slice(1) }) },

  {
    id: 'kasho', group: 'Bidding', label: 'كاشو, cards dealt again', slots: ['deal', 'floor-flip'],
    record: () => lastOf(3, find((s, prev) => prev.phase === 'kasho' && s.phase !== 'kasho')),
  },
  { id: 'card', group: 'Cards', label: 'One card is played', slots: CARDS,
    record: () => lastOf(2, find((s) => played(s) === 6)) },
  { id: 'trick', group: 'Cards', label: 'A full trick, then collected', slots: CARDS,
    record: () => lastOf(6, find((s) => played(s) === 13)) },
  { id: 'tricks', group: 'Cards', label: 'Three tricks in a row', slots: CARDS,
    record: () => lastOf(13, find((s) => played(s) === 20)) },
  { id: 'select', group: 'Cards', label: 'You look through your cards', slots: ['card-select'], record: quiet, presses: [0, 0.5, 1, 1.25, 1.5, 1.75].map(lift) },
  { id: 'select-play', group: 'Cards', label: 'You lift a card and play it at once', slots: ['card-select', 'cards'], record: quiet,
    presses: [0, 1.5, 3].flatMap((at) => [lift(at), [at + 0.15, () => soundEngine.playCardLanding(true)] as [number, () => void]]) },
  { id: 'turn', group: 'Cards', label: 'Your turn, and time runs out', slots: ['my-turn', 'time-low'],
    record: () => ({ ...lastOf(2, find((s) => played(s) > 5 && s.phase === 'playing' && s.round!.turnSeat === 0 && s.round!.currentTrick.length > 0)), myTurnSec: 7 }) },
  { id: 'project', group: 'Cards', label: 'Projects called, then laid open', slots: ['project', ...CARDS],
    record: () => lastOf(7, find((s) => played(s) === 8 && Object.values(createClientView(s, 0).round!.placedProjectsBySeat).some((x) => x?.length))) },
  { id: 'baloot', group: 'Cards', label: 'بلوت', slots: ['baloot', ...CARDS], record: () => lastOf(3, find(said('baloot'))) },
  { id: 'ekka', group: 'Cards', label: 'إكة', slots: CARDS, record: () => lastOf(3, find(said('ekka'))) },
  { id: 'sawa', group: 'Cards', label: 'سوا', slots: ['sawa', 'collect', 'round-win'],
    record: () => {
      const snaps = find((s) => s.phase === 'playing' && s.round!.currentTrick.length === 0 &&
        s.round!.hands[s.round!.turnSeat].length <= 4 && s.round!.hands[s.round!.turnSeat].length > 1 &&
        canClaimSawa(s.round!, s.round!.turnSeat)).slice(-1);
      const s = clone(snaps[0]);
      claimSawa(s, s.round!.turnSeat);
      snaps.push(clone(s));
      acceptPendingSawa(s);
      return { snaps: [...snaps, clone(s)] };
    } },

  { id: 'qayd-right', group: 'قيد', label: 'You catch a cheat', slots: ['qayd-open', 'qayd-win', 'card-pick'], record: () => qayd(true) },
  { id: 'qayd-wrong', group: 'قيد', label: 'You accuse wrongly', slots: ['qayd-open', 'qayd-fail', 'card-pick'], record: () => qayd(false) },

  { id: 'round-win', group: 'Results', label: 'You win the round', slots: ['round-win'], record: () => lastOf(3, find(playedOut(true))) },
  { id: 'round-lose', group: 'Results', label: 'You lose the round', slots: ['round-lose'], record: () => lastOf(3, find(playedOut(false))) },
  { id: 'kaboot', group: 'Results', label: 'كبوت for you', slots: ['kaboot'], record: () => lastOf(3, find(playedOut(true, 'kaboot'))) },
  { id: 'kaboot-lose', group: 'Results', label: 'كبوت against you', slots: ['kaboot-lose'], record: () => lastOf(3, find(playedOut(false, 'kaboot'))) },
  { id: 'match-win', group: 'Results', label: 'You win the match', slots: ['match-win', 'round-win'], record: () => matchEnd(true) },
  { id: 'match-lose', group: 'Results', label: 'You lose the match', slots: ['match-lose', 'round-lose'], record: () => matchEnd(false) },

  { id: 'buttons', group: 'Other', label: 'Buttons: tap, main, switch, open, close', slots: ['ui-tap', 'ui-main', 'ui-switch', 'ui-open', 'ui-close'],
    record: quiet, presses: (['tap', 'main', 'switch', 'open', 'close'] as const).map((k, i) => press(i * 0.7, k)) },
  { id: 'buttons-fast', group: 'Other', label: 'Many quick presses', slots: ['ui-tap', 'ui-switch'],
    record: quiet, presses: Array.from({ length: 16 }, (_, i) => press(i * 0.18, i < 8 ? 'tap' : 'switch')) },
  { id: 'chat', group: 'Other', label: 'A chat message arrives', slots: ['chat-ping', 'ui-tap'],
    record: () => ({ ...lastOf(1, find((s) => played(s) === 5)), chat: true }) },
  { id: 'count', group: 'Small sounds', label: 'Points count up, then down', slots: ['count-tick', 'count-end'], record: quiet,
    presses: [0, 1.5].flatMap((from) => Array.from({ length: 14 }, (_, i): [number, () => void] => [from + i * 0.045, () => soundEngine.playCount(i + 1, 14, from > 0)])) },
  { id: 'quick-play', group: 'Small sounds', label: 'Quick play fills up, then starts', slots: ['seat-taken', 'match-found'], record: quiet,
    presses: [...[0, 0.8, 1.6].map((at): [number, () => void] => [at, () => soundEngine.playSeatTaken()]), [2.4, () => soundEngine.playMatchFound()]] },
  alone('player-join', 'Somebody sits down', () => soundEngine.playJoin()),
  alone('player-leave', 'Somebody leaves', () => soundEngine.playLeave()),
  alone('message-pop', 'My message appears', () => soundEngine.playMessagePop()),
  alone('rank-up', 'The rank goes up', () => soundEngine.playRankChange(true), 2),
  alone('rank-down', 'The rank goes down', () => soundEngine.playRankChange(false), 2),
  alone('rank-reveal', 'The rank appears', () => soundEngine.playReveal(), 2),
  emote('cheer', 'Clapping'), emote('fire', 'Fire'), emote('laugh', 'Laughing'), emote('wow', 'Wow'), emote('sad', 'Sad'),
  emote('grumble', 'Cross'), emote('think', 'Thinking'), emote('hurry', 'Hurry up'), emote('coffee', 'Coffee'), emote('love', 'Heart'),
  emote('win', 'Congratulations'), emote('friendly', 'Hello, fair play'),
];
