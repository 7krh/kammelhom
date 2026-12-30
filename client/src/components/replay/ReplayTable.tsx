import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, List, Pause, Play, SkipBack, SkipForward, X } from '../Icons';
import { SUIT_SYMBOLS, createClientView, type MatchState, type RoundSummary, type SavedReplay, type Seat } from '@kammelhom/engine';
import { createGameAudio } from '../../audio/gameAudio';
import { soundEngine } from '../../audio/sounds';
import { holdStill } from '../../animations/cardMotion';
import { useCalm } from '../../animations/useMotion';
import { dir, nameOf, t } from '../../i18n';
import { EMPTY_META, type RoomMeta } from '../../net/useGameSocket';
import { Leaving } from '../modals/Leaving';
import { GameTable } from '../table/GameTable';
import { hintsFor, lastCard } from './hints';
import { THOUGHT_MS, reelOf, stepAfter, stepBefore, waitAfter } from './reel';
import { TimeLine } from './TimeLine';
import '../../online/english';
import './replay.css';

const SEATS: readonly Seat[] = [0, 1, 2, 3];
const SPEEDS = [1, 2, 4, 0.5];
/** Faster than this the voices would talk over each other. */
const LOUD_UNTIL = 2;
const OPEN_KEY = 'kammelhom_replay_open';
const nothing = () => {};
let shown = 0;

const Contract: React.FC<{ of: RoundSummary }> = ({ of: { mode, trumpSuit } }) => (
  <>
    {mode === 'sun' ? t('صن') : t('حكم')}
    {mode !== 'sun' && trumpSuit && <> <span className="rp-suit" data-red={trumpSuit === 'hearts' || trumpSuit === 'diamonds' || undefined}>{SUIT_SYMBOLS[trumpSuit]}</span></>}
  </>
);

interface ReplayTableProps {
  saved: SavedReplay & { film: NonNullable<SavedReplay['film']> };
  /** Whose place to sit in first. */
  seat?: Seat;
  onClose: () => void;
}

/** A finished match on the real table, over everything else. */
export const ReplayTable: React.FC<ReplayTableProps> = ({ saved, seat: first = 0, onClose }) => {
  const reel = useMemo(() => reelOf(saved.film, saved.cast), [saved]);
  const [id] = useState(() => `REPLAY-${++shown}`);
  /** `take` changes with every jump: a new table, because the old one would play everything in between. */
  const [now, setNow] = useState({ frame: 0, take: 0, fresh: true });
  const [seat, setSeat] = useState<Seat>(first);
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [listOpen, setListOpen] = useState(false);
  const calm = useCalm();
  const box = useRef<HTMLDialogElement>(null);
  const rounds = useRef<HTMLOListElement>(null);
  const audio = useRef(createGameAudio());

  const { frame, take } = now;
  const { state, deal } = reel.frames[frame];
  const isEnd = frame === reel.frames.length - 1;

  const jump = useCallback((to: number) => {
    soundEngine.cancelAll();
    const at = Math.max(0, Math.min(reel.frames.length - 1, to));
    // The start of a deal is dealt again. Anywhere else the table is simply there
    setNow((n) => ({ frame: at, take: n.take + 1, fresh: reel.deals.includes(at) }));
  }, [reel]);
  const forward = useCallback(() => setNow((n) => ({ ...n, frame: Math.min(reel.frames.length - 1, n.frame + 1) })), [reel]);
  const sitAt = (s: Seat) => {
    if (s === seat) return;
    soundEngine.cancelAll();
    setSeat(s);
    setNow((n) => ({ ...n, take: n.take + 1, fresh: false }));
  };
  const showAll = () => {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    setOpen(!open);
  };

  /** When each call was first seen here, so bubbles and voices belong to this showing and not to the old match. */
  const heard = useRef({ take: -1, at: new Map<string, number>() });
  const view = useMemo(() => {
    if (heard.current.take !== take) heard.current = { take, at: new Map(state.callouts.map((c) => [c.id, now.fresh ? Date.now() : 0])) };
    const { at } = heard.current;
    for (const c of state.callouts) if (!at.has(c.id)) at.set(c.id, Date.now());
    const { trick: _trick, players, ...rest } = state;
    const seated = Object.fromEntries(SEATS.map((s) => [s, { ...players[s], connected: true }]));
    const match = {
      ...rest,
      roomId: id,
      players: seated,
      callouts: state.callouts.map((c) => ({ ...c, createdAt: at.get(c.id)! })),
    } as unknown as MatchState;
    return createClientView(match, seat);
  }, [state, seat, take, id]);
  const meta = useMemo<RoomMeta>(
    () => ({ ...EMPTY_META, isSpectator: true, trickReveal: state.trick && { ...state.trick, tapDeadlineAt: 0, tappedSeats: [] } }),
    [state]
  );

  // Before the new table appears: its cards lie where they are and do not fly in
  const lastTake = useRef(-1);
  if (lastTake.current !== take) holdStill(!now.fresh);
  useEffect(() => {
    lastTake.current = take;
    holdStill(false);
  }, [take]);

  const isLoud = speed <= LOUD_UNTIL;
  const heardTake = useRef(-1);
  useEffect(() => {
    if (heardTake.current !== take || !isLoud) audio.current.reset();
    heardTake.current = take;
    if (!isLoud) return;
    audio.current.onState(view);
    audio.current.onMeta(meta);
  }, [view, meta, take, isLoud]);

  useEffect(() => {
    if (!playing || listOpen) return;
    if (isEnd) return setPlaying(false);
    const timer = window.setTimeout(forward, waitAfter(reel.frames[frame], speed));
    return () => window.clearTimeout(timer);
  }, [playing, listOpen, frame, take, speed, isEnd, reel, forward]);

  useLayoutEffect(() => {
    const el = box.current!;
    el.showModal();
    el.focus(); // for the keys
    return () => {
      el.close();
      soundEngine.cancelAll();
      holdStill(false);
    };
  }, []);

  // The list opens at the round that is on the table
  useLayoutEffect(() => {
    const list = rounds.current;
    const row = listOpen && list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (list && row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - row.offsetHeight) / 2;
  }, [listOpen]);

  const toggle = () => {
    if (isEnd) jump(0);
    setPlaying(!playing);
  };
  const back = () => {
    setPlaying(false);
    jump(stepBefore(reel, frame));
  };
  const next = () => {
    setPlaying(false);
    setNow((n) => ({ ...n, frame: stepAfter(reel, n.frame) }));
  };
  const goDeal = (d: number) => {
    if (d < 0 || d >= reel.deals.length) return;
    setListOpen(false);
    jump(reel.deals[d]);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const keys: Record<string, () => void> = {
      Space: toggle,
      ArrowRight: e.shiftKey ? () => goDeal(deal + 1) : next,
      ArrowLeft: e.shiftKey ? () => goDeal(deal - 1) : back,
      KeyH: showAll,
      Digit1: () => sitAt(0),
      Digit2: () => sitAt(1),
      Digit3: () => sitAt(2),
      Digit4: () => sitAt(3),
    };
    const run = keys[e.code];
    if (!run) return;
    e.preventDefault();
    run();
  };

  const from = reel.deals[deal];
  const last = (reel.deals[deal + 1] ?? reel.frames.length) - 1;
  const hints = useMemo(() => hintsFor(reel, deal, seat), [reel, deal, seat]);
  const marks: { frame: number; kind: string; text: string }[] = [
    ...reel.moments.filter((m) => m.frame >= from && m.frame <= last),
    ...hints.map((h) => ({ frame: h.frame, kind: 'hint', text: 'فيه ورقة أحسن' })),
  ];
  /** While the card it is about is the last one played. */
  const onTable = lastCard(state);
  const hint = hints.find((h) => h.frame <= frame && onTable !== null && h.played === onTable);
  const isWrong = onTable !== null && Boolean(state.round?.violations.some((v) => v.playedCard.id === onTable));
  const thought = reel.frames[frame].until;
  const isThinking = thought > THOUGHT_MS && !state.round?.summary && !isEnd;
  /** How the deal ended, once its last picture is known. */
  const endOf = (d: number) => reel.frames[(reel.deals[d + 1] ?? reel.frames.length) - 1].state.round;
  const summaryOf = (d: number) => endOf(d)?.summary ?? null;
  const mine = seat % 2;

  return (
    <dialog
      ref={box}
      className="rp-full"
      tabIndex={-1}
      dir={dir()}
      data-calm={calm || undefined}
      data-testid="replay-table"
      aria-label={t('إعادة الصكة')}
      onKeyDown={onKey}
      onCancel={(e) => {
        e.preventDefault();
        if (listOpen) setListOpen(false);
        else onClose();
      }}
    >
      <div className="rp-stage">
        <GameTable
          key={take}
          match={view}
          meta={meta}
          connected
          inDiscord={false}
          openHands={open ? state.round?.hands : undefined}
          onSeat={sitAt}
          onUpdateSettings={nothing}
          onSwitchSeat={nothing}
          onStartGame={() => jump(0)}
          onCut={nothing}
          onBid={nothing}
          onDouble={nothing}
          onDeclareProjects={nothing}
          onPlayCard={nothing}
          onClaimSawa={nothing}
          onAcceptSawa={nothing}
          onTakeTrick={nothing}
          onOpenQayd={nothing}
          onCancelQayd={nothing}
          onSubmitQayd={nothing}
          onQuickQayd={nothing}
          onDismissQaydVerdict={() => setNow((n) => ({ ...n, frame: stepAfter(reel, n.frame) }))}
          onNextRound={() => (deal + 1 < reel.deals.length ? goDeal(deal + 1) : jump(reel.frames.length - 1))}
          onReturnFromAfk={nothing}
          onSendEmote={nothing}
          onSendChat={nothing}
          onLeave={onClose}
          onNotify={nothing}
        />
      </div>

      <Leaving>{listOpen && (
        <div className="rp-rounds" data-testid="replay-rounds">
          <div className="rp-rounds-head">
            <h2 className="text-lg font-bold">{t('الجولات')}</h2>
            <button type="button" aria-label={t('إغلاق')} onClick={() => setListOpen(false)} className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
          </div>
          <ol ref={rounds}>
            {reel.deals.map((_, d) => {
              const s = summaryOf(d);
              const both: [number, number] = s ? [s.pointsUs, s.pointsThem] : [0, 0];
              return (
                <li key={d}>
                  <button type="button" aria-current={d === deal} onClick={() => goDeal(d)} className="rp-round" data-empty={!s || undefined}>
                    <span className="w-6 tabular-nums">{d + 1}</span>
                    <span className="flex-1 min-w-0 truncate text-start">
                      {s ? <><Contract of={s} /> · <bdi>{nameOf(state.players[s.buyerSeat] as never)}</bdi></> : d === reel.deals.length - 1 ? t('وقفت الصكة هنا') : t(typeof endOf(d)?.kashoSeat === 'number' ? 'كاشو' : 'ما اشترى أحد')}
                    </span>
                    {s && <span className="tabular-nums whitespace-nowrap">{t('لنا')} {both[mine]} · {t('لهم')} {both[1 - mine]}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}</Leaving>

      <div className="rp-panel">
        <div className="rp-seats" role="group" aria-label={t('شف من مكان مين؟')}>
          {SEATS.map((s) => (
            <button key={s} type="button" aria-pressed={s === seat} data-testid={`replay-seat-${s}`} onClick={() => sitAt(s)} className="rp-chip">
              <bdi className="truncate">{nameOf(state.players[s] as never)}</bdi>
            </button>
          ))}
        </div>
        <div dir="ltr" className="rp-time">
          <TimeLine
            min={from}
            max={last}
            value={frame}
            glide={playing && !listOpen && !isEnd && !calm ? waitAfter(reel.frames[frame], speed) : 0}
            onMove={(to) => {
              setPlaying(false);
              jump(to);
            }}
          >
            {last > from && marks.map((m) => (
              <button
                key={`${m.frame}${m.kind}`}
                type="button"
                title={t(m.text)}
                aria-label={t(m.text)}
                className="rp-mark"
                data-hint={m.kind === 'hint' || undefined}
                style={{ left: `calc(8px + (100% - 16px) * ${(m.frame - from) / (last - from)})` }}
                onClick={() => jump(stepBefore(reel, m.frame))}
              />
            ))}
          </TimeLine>
        </div>
        <div className="rp-buttons" dir="ltr">
          <button type="button" data-testid="replay-list" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)} className="rp-chip rp-list" dir={dir()}>
            <List className="w-4 h-4 shrink-0" />
            <span>{t('جولة {0}/{1}', deal + 1, reel.deals.length)}</span>
          </button>
          <button type="button" aria-label={t('رجّع')} data-testid="replay-back" disabled={frame === 0} onClick={back} className="rp-chip"><SkipBack className="w-5 h-5" /></button>
          <button type="button" aria-label={playing ? t('وقّف') : t('شغّل')} data-testid="replay-play" onClick={toggle} className="rp-chip rp-play">
            {playing ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
          </button>
          <button type="button" aria-label={t('قدّم')} data-testid="replay-next" disabled={isEnd} onClick={next} className="rp-chip"><SkipForward className="w-5 h-5" /></button>
          <button type="button" aria-label={t('السرعة')} data-testid="replay-speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} className="rp-chip tabular-nums">
            {speed}×
          </button>
          <button type="button" aria-pressed={open} aria-label={t('كل الأوراق')} title={t('كل الأوراق')} data-testid="replay-open" onClick={showAll} className="rp-chip">
            {open ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
          </button>
        </div>
        <div className="rp-notes" role="status">
          {isThinking && <span className="rp-note">{t('فكّر {0} ثانية', Math.round(thought / 1000))}</span>}
          {hint && <span className="rp-note" data-hint data-testid="replay-hint">{t('غالباً أحسن منها: {0}', `\u2066${hint.card.rank}${SUIT_SYMBOLS[hint.card.suit]}\u2069`)}</span>}
          {open && isWrong && <span className="rp-note" data-hint>{t('هذي الورقة مخالفة للقوانين')}</span>}
        </div>
      </div>
    </dialog>
  );
};
export default ReplayTable;
