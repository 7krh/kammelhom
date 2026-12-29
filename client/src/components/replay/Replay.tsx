import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from '../Icons';
import { SUIT_SYMBOLS, sortHand, unpackCards, type ReplayRound, type RoundOutcome, type Seat } from '@kammelhom/engine';
import { t } from '../../i18n';
import { useCalm } from '../../animations/useMotion';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { Rug } from '../table/Rug';
import { momentAt, placeOf, stepsOf } from './steps';
import { TimeLine } from './TimeLine';
import '../../online/english';
import './replay.css';

const SEATS: readonly Seat[] = [0, 1, 2, 3];
const STEP_MS = 1000;
const QUIET = 'text-sm font-semibold text-[#d9c7a4]';
const SAID: Record<ReplayRound['bids'][number]['action'], string> = {
  hokm: 'حكم', sun: 'صن', ashkal: 'أشكل', pass: 'بس', wala: 'ولا', hokm2: 'حكم ثاني', confirm_hokm: 'حكم', to_sun: 'صن', qablak: 'قبلك',
  double: 'دبل', hokm_open: 'مفتوح', hokm_close: 'مقفول', triple: 'ثري', four: 'فور', qahwa: 'قهوة', name_suit: 'حكم', kasho: 'كاشو',
};
const PROJECTS = { sira: 'سرا', '50': 'خمسين', '100': 'مية', '400': 'أربع مية' } as const;
const DOUBLES: Record<string, string> = { 2: 'دبل', 3: 'ثري', 4: 'فور', gahwa: 'قهوة' };
const OUTCOMES: Partial<Record<RoundOutcome, string>> = { khosara: 'خسران', kaboot: 'كبوت', qayd_valid: 'قيد صحيح', qayd_false: 'قيد غلط', sawa: 'سوا' };

const contractOf = ({ mode, trump, double }: ReplayRound): string =>
  mode === null
    ? t('ما اشترى أحد')
    : [mode === 'sun' ? t('صن') : `${t('حكم')}${trump ? ` ${SUIT_SYMBOLS[trump]}` : ''}`, DOUBLES[double] && t(DOUBLES[double])].filter(Boolean).join(' · ');

/** `still`: up to this step the cards simply lie there, because it was jumped to. Those played after it are thrown. */
interface Place { round: number; step: number; still: number }
const lying = (round: number, step: number): Place => ({ round, step, still: step });
/** How a card lies on the rug, by place. */
const LEAN = [4, -5, -3, 6];

interface ReplayProps {
  rounds: ReplayRound[];
  /** By seat. Without a name it is a computer. */
  names: Partial<Record<Seat, string>>;
  /** The seat drawn below. */
  below?: Seat;
}

/** A finished match with open cards, step by step. */
export const Replay: React.FC<ReplayProps> = ({ rounds, names, below = 0 }) => {
  const [at, setAt] = useState<Place>({ round: 0, step: 0, still: 0 });
  const [playing, setPlaying] = useState(false);
  const calm = useCalm();
  const round = rounds[at.round];
  const last = stepsOf(round);
  const isEnd = at.step >= last && at.round === rounds.length - 1;

  const move = (by: 1 | -1) =>
    setAt((was) => {
      const { round: r, step, still } = was;
      const next = step + by;
      if (next < 0) return r === 0 ? was : lying(r - 1, stepsOf(rounds[r - 1]));
      if (next > stepsOf(rounds[r])) return r === rounds.length - 1 ? was : lying(r + 1, 0);
      return by === 1 ? { round: r, step: next, still } : lying(r, next);
    });
  const go = (r: number) => setAt(lying(r, 0));

  useEffect(() => {
    if (!playing) return;
    if (isEnd) return setPlaying(false);
    const id = window.setTimeout(() => move(1), STEP_MS);
    return () => window.clearTimeout(id);
  });

  const now = momentAt(round, at.step);
  const wrong = new Set(unpackCards(round.wrong).map((c) => c.id));
  const nameOf = (seat: Seat) => names[seat] ?? t('كمبيوتر');
  const mine = below % 2;
  const sides = (both: readonly [number, number]) => (
    <span className="font-bold text-[#f8ebcf]">{t('لنا')} {both[mine]} · {t('لهم')} {both[1 - mine]}</span>
  );
  const marked = (id: string) => (wrong.has(id) && now.played.has(id) ? true : undefined);
  const isOver = at.step >= last;
  const isMoving = at.step > at.still;
  /** The trick before, on its way to who won it. */
  const before = isMoving && now.trick.length === 1 && at.step - 1 > round.bids.length ? momentAt(round, at.step - 1) : undefined;
  const onRug = (seat: Seat) => ({ 'data-place': placeOf(seat, below), style: lampOn(LEAN[placeOf(seat, below)]) });
  /** The step in which this card of the trick was played. */
  const stepOf = (i: number) => at.step - now.trick.length + 1 + i;
  const floor = round.floor ? unpackCards(round.floor)[0] : undefined;

  return (
    <div className="flex flex-col gap-3 min-w-0" data-calm={calm || undefined} data-testid="replay">
      <div className="flex items-center gap-2">
        <button type="button" aria-label={t('الجولة اللي قبل')} disabled={at.round === 0} onClick={() => go(at.round - 1)} className="btn-night w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer">
          <ChevronRight className="w-5 h-5 ltr:rotate-180" />
        </button>
        <div className="flex-1 min-w-0 text-center leading-snug">
          <div className="text-base font-bold">{t('الجولة {0} من {1}', at.round + 1, rounds.length)}</div>
          <div className={QUIET}>
            {contractOf(round)}
            {round.buyer !== null && <> · {t('اشترى {0}', `\u2068${nameOf(round.buyer)}\u2069`)}</>}
          </div>
        </div>
        <button type="button" aria-label={t('الجولة اللي بعد')} disabled={at.round === rounds.length - 1} data-testid="replay-next-round" onClick={() => go(at.round + 1)} className="btn-night w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer">
          <ChevronLeft className="w-5 h-5 ltr:rotate-180" />
        </button>
      </div>

      <div className="rp-table" dir="ltr">
        {SEATS.map((seat) => (
          <div key={seat} className="rp-seat" data-place={placeOf(seat, below)}>
            <span className="rp-name" data-turn={now.turn === seat || now.wonBy === seat || undefined}>
              <bdi className="truncate">{nameOf(seat)}</bdi>
            </span>
            <div className="rp-hand">
              {sortHand(unpackCards(round.hands[seat]), round.mode, round.trump).map((card) => (
                <span key={card.id} className="rp-card" data-played={now.played.has(card.id) || undefined} data-wrong={marked(card.id)}>
                  <PlayingCard card={card} size="xs" />
                </span>
              ))}
            </div>
          </div>
        ))}
        <div className="rp-mid">
          <Rug className="rp-rug" />
          {at.step <= round.bids.length && floor && (
            <span className="rp-card" style={{ transform: 'translate(-50%, -50%)' }}><PlayingCard card={floor} size="sm" /></span>
          )}
          {before?.trick.map(({ seat, card }) => (
            <span key={card.id} className="rp-card" {...onRug(seat)} data-to={placeOf(before.wonBy!, below)} aria-hidden="true">
              <PlayingCard card={card} size="sm" />
            </span>
          ))}
          {now.trick.map(({ seat, card }, i) => (
            <span key={card.id} className="rp-card" {...onRug(seat)} data-thrown={stepOf(i) > at.still || undefined} data-wrong={marked(card.id)}>
              <PlayingCard card={card} size="sm" />
            </span>
          ))}
          {SEATS.map((seat) => {
            const bid = now.said[seat];
            return bid && (
              <span key={seat} className="rp-said" data-place={placeOf(seat, below)}>
                {t(SAID[bid.action])}{bid.suit && ` ${SUIT_SYMBOLS[bid.suit]}`}
              </span>
            );
          })}
        </div>
      </div>

      <TimeLine
        min={0}
        max={last}
        value={at.step}
        onMove={(step) => {
          setPlaying(false);
          setAt(lying(at.round, step));
        }}
      />
      <div className="grid grid-cols-3 gap-2">
        <button type="button" disabled={at.round === 0 && at.step === 0} data-testid="replay-back" onClick={() => { setPlaying(false); move(-1); }} className="btn-night h-12 rounded-xl text-sm font-bold cursor-pointer">
          {t('رجّع')}
        </button>
        <button
          type="button"
          data-testid="replay-play"
          onClick={() => {
            if (isEnd) go(0);
            setPlaying(!playing);
          }}
          className="btn-go h-12 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          {playing ? t('وقّف') : t('شغّل')}
        </button>
        <button type="button" disabled={isEnd} data-testid="replay-next" onClick={() => { setPlaying(false); move(1); }} className="btn-night h-12 rounded-xl text-sm font-bold cursor-pointer">
          {t('قدّم')}
        </button>
      </div>

      <div className={`${QUIET} flex flex-col gap-1`} role="status">
        <span>{t('الأكلات')}: {sides(now.won)}</span>
        {round.projects.length > 0 && at.step > round.bids.length && (
          <span>{t('المشاريع')}: {round.projects.map(({ seat, type }) => `\u2068${nameOf(seat)}\u2069 ${t(PROJECTS[type])}`).join(' · ')}</span>
        )}
        {[...now.played].some((id) => wrong.has(id)) && <span className="font-bold text-[#f0c662]">{t('الورقة المحددة بالذهبي مخالفة للقوانين')}</span>}
        {isOver && round.qayd && <span>{t('قيد {0}', `\u2068${nameOf(round.qayd.by)}\u2069`)}</span>}
        {isOver && (round.end ? (
          <span>
            {t('نتيجة الجولة')}: {sides(round.end.points)}
            {OUTCOMES[round.end.outcome] && ` · ${t(OUTCOMES[round.end.outcome]!)}`}
            <span className="block">{t('المجموع')}: {sides(round.end.total)}</span>
          </span>
        ) : (
          <span>{t('وقفت الصكة هنا')}</span>
        ))}
      </div>
    </div>
  );
};
