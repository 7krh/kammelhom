import React, { Suspense, useState } from 'react';
import { lazy } from '../../lazy';
import type { QuickStatus } from '@kammelhom/engine';
import { Bot, LoaderCircle, Plus, Trophy, Users } from '../Icons';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { useLiveResting } from '../../net/resting';
import { latinDigits, t } from '../../i18n';
import type { LobbyPage } from './LobbyScreen';
import { Logo } from '../Logo';
import { useArt } from './LobbyParts';
import { OpenTables } from './OpenTables';

const QuickWaiting = lazy(() => import('./QuickPlay').then((m) => ({ default: m.QuickWaiting })));

interface HomePageProps {
  name: string;
  avatarUrl?: string;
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
}

/** A table that is waiting for this player, above everything else. */
const TableStrip: React.FC<{ text: React.ReactNode; children: React.ReactNode }> = ({ text, children }) => (
  <div className="lobby-panel lobby-in shrink-0 rounded-2xl! ps-4 pe-2.5 pt-2 pb-2.5 flex items-center justify-between gap-3 text-sm sm:text-base font-bold">
    <span className="min-w-0">{text}</span>
    {children}
  </div>
);

const mode =
  'h-20 short:h-12 lg:h-16 px-2 rounded-2xl short:rounded-xl text-base lg:text-lg leading-tight font-bold flex flex-col short:flex-row lg:flex-row items-center justify-center gap-1.5 lg:gap-2.5 cursor-pointer';
const modeIcon = 'w-7 h-7 short:w-5 short:h-5 lg:w-6 lg:h-6 shrink-0';

export const HomePage: React.FC<HomePageProps> = ({
  name,
  avatarUrl,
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
}) => {
  const [code, setCode] = useState('');
  const resting = useLiveResting();
  const art = useArt();
  const quickLook = `${activeRoomId ? 'btn-sand' : 'btn-go'} home-quick h-24 short:h-20 ps-5 pe-3 rounded-2xl flex items-center justify-between`;
  const quickFace = (
    <>
      <span className={`text-start ${resting ? '' : 'whitespace-nowrap shrink-0'}`}>
        <span className="block text-3xl lg:text-4xl leading-tight font-bold">{t('لعب سريع')}</span>
        <span className="block text-base leading-snug font-semibold">{t(resting ? 'اللعب المباشر متوقف شوي ويرجع قريب' : 'أونلاين')}</span>
      </span>
      {resting ? null : connected ? <img src={`${art}/fan.webp`} alt="" draggable={false} className="home-fan" /> : <LoaderCircle className="w-8 h-8 mx-8 animate-spin motion-reduce:animate-none" />}
    </>
  );

  return (
    <main className="home-main lobby-in flex-1 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:px-8 lg:py-5 flex flex-col gap-3 sm:gap-4 sm:justify-center">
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

      <div className="home-logo flex items-center justify-center sm:short:hidden">
        <Logo className="lobby-logo" />
      </div>

      <div className="home-panels flex flex-col gap-3 sm:grid sm:grid-cols-[minmax(320px,5fr)_6fr] sm:gap-5 lg:gap-8">
        <section className="home-play lobby-panel" aria-label={t('العب')}>
          <div className="p-3 pb-3.5 lg:p-5 flex flex-col gap-3 lg:gap-4">
            {quick ? (
              <Suspense fallback={<div className={quickLook}>{quickFace}</div>}>
                <QuickWaiting
                  status={quick}
                  connected={connected}
                  name={name}
                  avatarUrl={avatarUrl}
                  cover={<div aria-hidden="true" className={`quick-cover ${quickLook}`}>{quickFace}</div>}
                  onLeave={onLeaveQuick}
                />
              </Suspense>
            ) : (
              <button
                type="button"
                data-testid="lobby-quick-play"
                disabled={!connected}
                onClick={onQuick}
                className={`${quickLook} cursor-pointer`}
              >
                {quickFace}
              </button>
            )}

            <div className="home-modes grid grid-cols-2 gap-3">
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
