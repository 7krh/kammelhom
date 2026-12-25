import React, { Suspense, useState } from 'react';
import { lazy } from '../../lazy';
import type { QuickStatus } from '@kammelhom/engine';
import { BookOpen, Bot, LoaderCircle, MessageSquareWarning, Plus, Trophy, Users } from 'lucide-react';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { useLiveResting } from '../../net/resting';
import { latinDigits, t } from '../../i18n';
import type { LobbyPage } from './LobbyScreen';
import { OpenTables } from './OpenTables';

const QuickWaiting = lazy(() => import('./QuickPlay').then((m) => ({ default: m.QuickWaiting })));

interface HomePageProps {
  connected: boolean;
  rooms: PublicRoomSummary[];
  /** A match this player is still in. */
  activeRoomId: string | null;
  /** The table of the player's voice channel in Discord. */
  voiceRoom?: PublicRoomSummary;
  quick: QuickStatus | null;
  onQuick: () => void;
  onLeaveQuick: () => void;
  onBots: () => void;
  onOpenTable: () => void;
  onPage: (page: LobbyPage) => void;
  onJoinCode: (code: string) => void;
  onJoinListed: (room: PublicRoomSummary) => void;
  onReport: () => void;
  onHowTo: () => void;
}

/** A table that is waiting for this player, above everything else. */
const TableStrip: React.FC<{ text: React.ReactNode; children: React.ReactNode }> = ({ text, children }) => (
  <div className="lobby-panel lobby-in shrink-0 rounded-2xl! ps-4 pe-2.5 pt-2 pb-2.5 flex items-center justify-between gap-3 text-sm sm:text-base font-bold">
    <span className="min-w-0">{text}</span>
    {children}
  </div>
);

/** Three cards in hand, the same ones as in the logo. */
const Fan: React.FC = () => (
  <svg viewBox="0 0 150 92" className="lobby-fan h-23 short:h-19 -mt-3 min-w-0" aria-hidden="true" stroke="#140d08" strokeWidth="3">
    <g style={{ '--turn': '-17deg' } as React.CSSProperties}>
      <rect x="52" y="12" width="46" height="66" rx="8" fill="#fff6e4" />
      <path stroke="none" fill="#140d08" transform="translate(56 16) scale(.13)" d={SPADE} />
      <path stroke="none" fill="#140d08" transform="translate(60.5 31) scale(.29)" d={SPADE} />
    </g>
    <g style={{ '--turn': '0deg' } as React.CSSProperties}>
      <rect x="52" y="12" width="46" height="66" rx="8" fill="#fff6e4" />
      <path stroke="none" fill="#140d08" transform="translate(56 16) scale(.13)" d={CLUB} />
      <path stroke="none" fill="#140d08" transform="translate(60.5 31) scale(.29)" d={CLUB} />
    </g>
    <g style={{ '--turn': '17deg' } as React.CSSProperties}>
      <rect x="52" y="12" width="46" height="66" rx="8" fill="#2a211a" />
      <path stroke="none" fill="#eab43c" d="M75 26 89 45 75 64 61 45z" />
    </g>
  </svg>
);
const SPADE =
  'M50 4C60 22 94 40 94 62C94 76 84 83 74 83C65 83 57 78 53 70C54 82 58 91 67 96L33 96C42 91 46 82 47 70C43 78 35 83 26 83C16 83 6 76 6 62C6 40 40 22 50 4Z';
const CLUB =
  'M50 5A22 22 0 0 1 66 42A22 22 0 1 1 54 66C55 80 59 91 67 96H33C41 91 45 80 46 66A22 22 0 1 1 34 42A22 22 0 0 1 50 5Z';

const mode =
  'h-20 short:h-12 lg:h-16 px-2 rounded-2xl short:rounded-xl text-base lg:text-lg leading-tight font-bold flex flex-col short:flex-row lg:flex-row items-center justify-center gap-1.5 lg:gap-2.5 cursor-pointer';
const modeIcon = 'w-7 h-7 short:w-5 short:h-5 lg:w-6 lg:h-6 shrink-0';

const corner = 'lobby-on-sand sm:hidden absolute top-0 w-20 min-h-11 py-1 rounded-xl flex flex-col items-center gap-1 text-xs font-bold leading-tight cursor-pointer';
const cornerIcon = 'w-10 h-10 rounded-full bg-[#f8ebcf] border-2 border-[var(--line)] flex items-center justify-center';

export const HomePage: React.FC<HomePageProps> = ({
  connected,
  rooms,
  activeRoomId,
  voiceRoom,
  quick,
  onQuick,
  onLeaveQuick,
  onBots,
  onOpenTable,
  onPage,
  onJoinCode,
  onJoinListed,
  onReport,
  onHowTo,
}) => {
  const [code, setCode] = useState('');
  const resting = useLiveResting();

  return (
    <main className="lobby-in flex-1 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:px-8 lg:py-5 flex flex-col gap-3 sm:gap-4 sm:justify-center">
      {activeRoomId && (
        <TableStrip
          text={
            <>
              {t('لديك جلسة جارية')}{' '}
              {!/^(RANKED|QUICK)-/.test(activeRoomId) && <bdi className="text-[#d9c7a4]">{activeRoomId}</bdi>}
            </>
          }
        >
          <button
            type="button"
            data-testid="lobby-return"
            disabled={!connected}
            onClick={() => onJoinCode(activeRoomId)}
            className="btn-go h-11 px-5 rounded-xl shrink-0 cursor-pointer"
          >
            {t('عودة للجلسة')}
          </button>
        </TableStrip>
      )}
      {voiceRoom && voiceRoom.roomId !== activeRoomId && (
        <TableStrip
          text={
            <>
              {t('جلسة القناة الصوتية')}{' '}
              <bdi dir="ltr" className="ms-1 text-[#f0c662]">
                {voiceRoom.playerCount}/4
              </bdi>
            </>
          }
        >
          <button
            type="button"
            data-testid="lobby-voice-table"
            disabled={!connected}
            onClick={() => onJoinListed(voiceRoom)}
            className="btn-sand h-11 px-5 rounded-xl shrink-0 cursor-pointer"
          >
            {t('انضمام')}
          </button>
        </TableStrip>
      )}

      <div className="relative flex items-center justify-center sm:short:hidden">
        <img src="assets/kammelhom-logo.svg" alt={t('كمّلهم')} draggable={false} className="lobby-logo w-auto" />
        <button
          type="button"
          data-testid="lobby-howto-phone"
          onClick={onHowTo}
          className={`${corner} -start-1`}
        >
          <span className={cornerIcon}>
            <BookOpen className="w-5 h-5" />
          </span>
          {t('كيف تلعب')}
        </button>
        <button
          type="button"
          data-testid="lobby-report-phone"
          onClick={onReport}
          className={`${corner} -end-1`}
        >
          <span className={cornerIcon}>
            <MessageSquareWarning className="w-5 h-5" />
          </span>
          {t('بلاغ أو اقتراح')}
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:grid sm:grid-cols-[minmax(320px,5fr)_6fr] sm:gap-5 lg:gap-8">
        <section className="lobby-panel" aria-label={t('العب')}>
          <div className="p-3 pb-3.5 lg:p-5 flex flex-col gap-3 lg:gap-4">
            {quick ? (
              <Suspense fallback={<div className="h-24 short:h-20" />}>
                <QuickWaiting status={quick} connected={connected} onLeave={onLeaveQuick} />
              </Suspense>
            ) : (
              <button
                type="button"
                data-testid="lobby-quick-play"
                disabled={!connected}
                onClick={onQuick}
                className={`${activeRoomId ? 'btn-sand' : 'btn-go'} h-24 short:h-20 ps-5 pe-3 rounded-2xl flex items-center justify-between cursor-pointer`}
              >
                <span className={`text-start ${resting ? '' : 'whitespace-nowrap shrink-0'}`}>
                  <span className="block text-3xl lg:text-4xl leading-tight font-bold">{t('لعب سريع')}</span>
                  <span className="block text-base leading-snug font-semibold">{t(resting ? 'اللعب المباشر متوقف شوي ويرجع قريب' : 'أونلاين')}</span>
                </span>
                {resting ? null : connected ? <Fan /> : <LoaderCircle className="w-8 h-8 mx-8 animate-spin motion-reduce:animate-none" />}
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button type="button" data-testid="lobby-ranked" onClick={() => onPage('ranked')} className={`${mode} btn-sand`}>
                <Trophy className={modeIcon} />
                {t('تنافسي')}
              </button>
              <button type="button" data-testid="tab-create" onClick={onOpenTable} className={`${mode} btn-sand`}>
                <Plus className={modeIcon} />
                {t('افتح جلسة')}
              </button>
              <button type="button" data-testid="lobby-leagues" onClick={() => onPage('leagues')} className={`${mode} btn-night`}>
                <Users className={modeIcon} />
                {t('الدوريات')}
              </button>
              <button
                type="button"
                data-testid="lobby-bots"
                disabled={!connected}
                onClick={onBots}
                className={`${mode} btn-night`}
              >
                <Bot className={modeIcon} />
                {t('ضد الكمبيوتر')}
              </button>
            </div>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                onJoinCode(code.trim());
              }}
            >
              <input
                type="text"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                data-testid="join-code-input"
                value={code}
                onChange={(e) => setCode(latinDigits(e.target.value).toUpperCase())}
                placeholder={t('كود الجلسة')}
                aria-label={t('كود الجلسة')}
                maxLength={10}
                className="lobby-field flex-1 min-w-0 h-11 lg:h-12 rounded-xl px-3 text-base font-bold text-center"
              />
              <button
                type="submit"
                data-testid="join-code-submit"
                disabled={!connected || !code.trim()}
                className="btn-sand h-11 lg:h-12 px-5 rounded-xl text-sm font-bold cursor-pointer"
              >
                {t('دخول')}
              </button>
            </form>
          </div>
        </section>

        <OpenTables rooms={rooms} connected={connected} onJoin={onJoinListed} onOpen={onOpenTable} />
      </div>
    </main>
  );
};
