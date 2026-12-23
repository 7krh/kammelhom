import React, { Suspense, lazy, useState } from 'react';
import type { QuickStatus } from '@kammelhom/engine';
import { BookOpen, Bot, LoaderCircle, MessageSquareWarning, Play, Plus, Trophy, Users } from 'lucide-react';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { t } from '../../i18n';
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
  <div className="lobby-panel rounded-2xl! ps-4 pe-2.5 pt-2 pb-2.5 flex items-center justify-between gap-3 text-sm sm:text-base font-bold">
    <span className="min-w-0">{text}</span>
    {children}
  </div>
);

const mode =
  'h-13 short:h-12 lg:h-16 px-2 rounded-xl text-base lg:text-lg font-bold flex items-center justify-center gap-2 cursor-pointer';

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

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:px-8 lg:py-5 flex flex-col gap-3 sm:gap-4 sm:justify-center">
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
          className="lobby-on-sand sm:hidden absolute top-0 start-0 min-h-11 py-1 px-1.5 rounded-xl flex flex-col items-center gap-0.5 text-xs font-bold cursor-pointer"
        >
          <BookOpen className="w-6 h-6" />
          {t('كيف تلعب')}
        </button>
        <button
          type="button"
          data-testid="lobby-report-phone"
          onClick={onReport}
          className="lobby-on-sand sm:hidden absolute top-0 end-0 min-h-11 py-1 px-1.5 rounded-xl flex flex-col items-center gap-0.5 text-xs font-bold cursor-pointer"
        >
          <MessageSquareWarning className="w-6 h-6" />
          {t('بلاغ أو اقتراح')}
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:grid sm:grid-cols-[minmax(320px,5fr)_6fr] sm:gap-5 lg:gap-8">
        <section className="lobby-panel" aria-label={t('العب')}>
          <div className="lobby-weave" />
          <div className="p-3 pb-4 lg:p-5 flex flex-col gap-3 lg:gap-4">
            {quick ? (
              <Suspense fallback={<div className="h-20 lg:h-24" />}>
                <QuickWaiting status={quick} connected={connected} onLeave={onLeaveQuick} />
              </Suspense>
            ) : (
              <button
                type="button"
                data-testid="lobby-quick-play"
                disabled={!connected}
                onClick={onQuick}
                className={`${activeRoomId ? 'btn-sand' : 'btn-go'} h-20 lg:h-24 rounded-2xl flex items-center justify-center gap-x-3.5 cursor-pointer`}
              >
                {connected ? (
                  <Play className="w-8 h-8 lg:w-9 lg:h-9 fill-current" />
                ) : (
                  <LoaderCircle className="w-8 h-8 animate-spin motion-reduce:animate-none" />
                )}
                <span className="text-start">
                  <span className="block text-2xl lg:text-3xl leading-tight font-bold">{t('لعب سريع')}</span>
                  <span className="block text-sm lg:text-base leading-snug font-semibold">{t('أونلاين')}</span>
                </span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button type="button" data-testid="lobby-ranked" onClick={() => onPage('ranked')} className={`${mode} btn-sand`}>
                <Trophy className="w-5 h-5" />
                {t('تنافسي')}
              </button>
              <button type="button" data-testid="tab-create" onClick={onOpenTable} className={`${mode} btn-sand`}>
                <Plus className="w-5 h-5" />
                {t('افتح جلسة')}
              </button>
              <button type="button" data-testid="lobby-leagues" onClick={() => onPage('leagues')} className={`${mode} btn-night`}>
                <Users className="w-5 h-5" />
                {t('الدوريات')}
              </button>
              <button
                type="button"
                data-testid="lobby-bots"
                disabled={!connected}
                onClick={onBots}
                className={`${mode} btn-night`}
              >
                <Bot className="w-5 h-5" />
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
                onChange={(e) => setCode(e.target.value.toUpperCase())}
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
