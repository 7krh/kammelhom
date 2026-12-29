import { ClientMatchView, partnerOf } from '@kammelhom/engine';
import type { TableControlsState } from './controlsState';

/** Set only for a player who asked to be taught: the hints they have seen. Gone once their first match ends. */
const KEY = 'kammelhom_hints';

export const startHints = (): void => localStorage.setItem(KEY, '');
export const endHints = (): void => localStorage.removeItem(KEY);
export const seenHints = (): string[] | null => localStorage.getItem(KEY)?.split(' ') ?? null;
export const rememberHint = (id: string): void => {
  const seen = seenHints();
  if (seen && !seen.includes(id)) localStorage.setItem(KEY, [...seen, id].join(' '));
};

/** Words between stars are the ones on the buttons. */
export const HINTS = {
  buy: 'ورقة الأرض لمن يشتري *حكم* أو *صن*. مو متأكد؟ قل *بس*',
  kinds: '*حكم*: لون ورقة الأرض يغلب كل الألوان. *صن*: ما فيه لون يغلب',
  second: 'محد اشترى. *حكم ثاني*: تختار لون ثاني يصير الحكم',
  suit: 'اختر اللون اللي يغلب كل الألوان',
  ask: 'فيه من يبيها *حكم*. تقدر تاخذها *صن*، أو تقول *بس*',
  confirm: 'أكّد *حكم*، أو اقلبها *صن* بنقاط أعلى',
  double: '*دبل* يضاعف نقاط الجولة. مو متأكد؟ قل *بس*',
  tap: 'دورك! اضغط ورقة وترتفع، واضغطها مرة ثانية وتنلعب',
  projects: 'عندك مشروع؟ أعلنه من *المشاريع* قبل أول ورقة تلعبها',
  follow: 'العب نفس لون أول ورقة. الغامقة ما تنلعب الحين',
  trump: 'ما عندك نفس اللون، فلازم تلعب *حكم*',
  partner: 'خويك اللي قدامك أخذ الأكلة، ونقاطها لكم الاثنين',
  lead: 'أخذت الأكلة، فأنت تبدأ اللي بعدها',
} as const;
export type HintId = keyof typeof HINTS;

/** What fits this very turn, the most useful first. It explains the game and never says which card or bid is good. */
function hintsNow(match: ClientMatchView, controls: TableControlsState): HintId[] {
  const round = match.round;
  if (!round) return [];
  const { bidding, hand, playing } = controls;

  if (bidding.isLiveTurn) {
    const can = (action: string) => bidding.buttons.some((b) => b.action === action);
    if (can('name_suit')) return ['suit'];
    if (can('confirm_hokm')) return can('to_sun') ? ['confirm'] : [];
    if (bidding.biddingPhase === 'hokm_ask') return can('sun') ? ['ask'] : [];
    if (can('hokm2')) return ['second'];
    if (can('hokm')) return ['buy', 'kinds'];
    return can('double') ? ['double'] : [];
  }

  // Projects on the rug lie where the hint would
  if (!hand.canPlayCardNow || Object.values(round.placedProjectsBySeat).some((p) => p?.length)) return [];
  const now: HintId[] = ['tap'];
  if (playing.projectsButton.enabled) now.push('projects');

  const led = round.currentTrick[0]?.card.suit;
  const dark = round.myHand.filter((c) => hand.dimmedCardIds.includes(c.id));
  const light = round.myHand.filter((c) => !dark.includes(c));
  if (led && dark.length > 0 && light.length > 0) {
    if (dark.every((c) => c.suit !== led) && light.every((c) => c.suit === led)) now.push('follow');
    else if (round.myHand.every((c) => c.suit !== led) && light.every((c) => c.suit === round.trumpSuit)) now.push('trump');
  }

  const winner = round.completedTricks.at(-1)?.winnerSeat;
  if (winner === partnerOf(match.viewerSeat)) now.push('partner');
  if (winner === match.viewerSeat && !led) now.push('lead');
  return now;
}

/** Each hint is for one turn, and one turn has one hint. */
export const nextHint = (match: ClientMatchView, controls: TableControlsState, seen: string[]): HintId | null =>
  hintsNow(match, controls).find((id) => !seen.includes(id)) ?? null;
