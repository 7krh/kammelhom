import React, { Suspense, useEffect, useRef, useState } from 'react';
import { lazy } from '../../lazy';
import { DEFAULT_TABLE_PREFERENCES, type Me } from '@kammelhom/engine';
import { CircleUserRound, LifeBuoy, Palette, RotateCcw, Spade, Volume2 } from '../Icons';
import { useCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { useSettings } from '../../settings';
import { UserAccount, UserPreferences } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { LookSettings, forgetPicks } from '../settings/LookSettings';
import { PlaySettings } from '../settings/PlaySettings';
import { SoundSettings } from '../settings/SoundSettings';
import { SupportSettings } from '../settings/SupportSettings';
import type { SupportStart } from '../support/SupportWindow';
import { Avatar, Choice, LobbyDialog, NewDot } from './LobbyParts';
import '../../styles/settings.css';

const AccountPanel = lazy(() => import('../account/AccountPanel'));

const SECTIONS = [
  ['sound', 'الصوت', Volume2],
  ['play', 'اللعب', Spade],
  ['look', 'المظهر', Palette],
  ['account', 'الحساب', CircleUserRound],
  ['support', 'الدعم', LifeBuoy],
] as const;
export type SettingsSection = (typeof SECTIONS)[number][0];

/** Everything on these pages except the player's voice. */
const DEFAULTS: Partial<UserPreferences> = {
  ...DEFAULT_TABLE_PREFERENCES,
  sfxEnabled: true,
  voiceEnabled: true,
  biddingPredetermination: true,
  sawaConfirmation: true,
};

interface AccountSettingsModalProps {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  /** Set at the table, where the account is out of reach. */
  table?: { myTurn: boolean };
  me: Me | null;
  inDiscord: boolean;
  onReloadMe: () => void;
  onSupport: (start: SupportStart) => void;
  onHowTo: () => void;
  account: UserAccount | null;
  fallbackName: string;
  fallbackAvatarUrl?: string;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

/** A shadow over the lower edge for as long as there is more below it. */
const MoreBelow: React.FC = () => {
  const end = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([seen]) => setMore(!seen.isIntersecting), { root: end.current!.closest('.lobby-scroll') });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div className="settings-more" data-on={more} aria-hidden="true" />
      <span ref={end} className="settings-end" aria-hidden="true" />
    </>
  );
};

/** The one settings window, for the menu and for the table. */
const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  section,
  onSection,
  table,
  me,
  inDiscord,
  onReloadMe,
  onSupport,
  onHowTo,
  account,
  fallbackName,
  fallbackAvatarUrl,
  onUpdatePrefs,
  onClose,
}) => {
  const calm = useCalm();
  const { rug } = useSettings();
  const [resetting, setResetting] = useState(false);
  /** Changed here, before the server has answered. */
  const [changed, setChanged] = useState<Partial<UserPreferences>>({});
  const prefs: UserPreferences = {
    voiceActor: 'voice-1',
    sfxEnabled: true,
    voiceEnabled: true,
    defaultRuleMode: 'qayd',
    defaultTurnTimeoutSec: 15,
    ...account?.preferences,
    ...changed,
  };
  const save = (patch: Partial<UserPreferences>) => {
    setChanged((before) => ({ ...before, ...patch }));
    if (patch.sfxEnabled !== undefined) soundEngine.sfxEnabled = patch.sfxEnabled;
    if (patch.voiceEnabled !== undefined) soundEngine.voiceEnabled = patch.voiceEnabled;
    onUpdatePrefs(patch);
  };

  const sections = SECTIONS.filter(([id]) => id !== 'account' || !table);
  const unread = Boolean(me?.unreadTickets);
  const displayName = me && me.name !== 'لاعب' ? me.name : t(account?.displayName || fallbackName || 'لاعب');
  const avatarUrl = me?.avatarUrl || account?.avatarUrl || fallbackAvatarUrl;
  const stats = account?.stats ?? { played: 0, wins: 0, losses: 0 };
  const statCells = [
    [t('لعب'), stats.played],
    [t('فوز'), stats.wins],
    [t('خسارة'), stats.losses],
  ];

  return (
    <LobbyDialog
      title={
        <>
          {t('الإعدادات')}
          {table?.myTurn && (
            <span role="status" data-testid="settings-my-turn" className="animate-pop-in ms-1 px-2.5 py-0.5 rounded-lg border-2 border-[var(--line)] bg-[#e3ac36] text-sm text-[#2c1e04]">
              {t('دورك الحين')}
            </span>
          )}
        </>
      }
      testId="account-settings-modal"
      backdropTestId="account-settings-backdrop"
      maxWidth={`settings-panel max-w-2xl ${table ? 'settings-at-table short:max-w-xl' : ''}`}
      onClose={onClose}
    >
      <nav className="settings-nav" style={{ '--sections': sections.length } as React.CSSProperties} data-calm={calm || undefined} aria-label={t('الإعدادات')}>
        <span className="settings-here" style={{ '--at': sections.findIndex(([id]) => id === section) } as React.CSSProperties} />
        {sections.map(([id, label, Icon]) => (
          <Choice
            key={id}
            data-testid={id === 'account' ? 'account-tab' : `settings-${id}`}
            selected={section === id}
            onClick={(e) => {
              e.currentTarget.closest('.lobby-scroll')!.scrollTop = 0;
              setResetting(false);
              onSection(id);
            }}
            className="relative max-sm:flex-col max-sm:gap-0.5 max-sm:py-1.5 max-sm:text-xs sm:justify-start sm:gap-2.5 sm:px-3 sm:text-base"
          >
            <Icon className="w-5 h-5 shrink-0" />
            {t(label)}
            {id === 'support' && unread && <NewDot className="max-sm:absolute max-sm:top-1 max-sm:end-1" />}
          </Choice>
        ))}
      </nav>

      <div key={section} data-calm={calm || undefined} className="lobby-in relative min-w-0 p-4 sm:p-5 flex flex-col gap-5">
        {section === 'sound' && <SoundSettings prefs={prefs} onSave={save} />}
        {section === 'play' && <PlaySettings prefs={prefs} onSave={save} />}
        {section === 'look' && <LookSettings onSave={save} />}
        {section === 'support' && <SupportSettings unread={unread} inDiscord={inDiscord} onSupport={onSupport} onHowTo={onHowTo} />}

        {section === 'account' ? (
          <>
            <div className="me-rug flex items-center gap-3" data-rug={rug}>
              <span className="relative shrink-0">
                <Avatar name={displayName} url={avatarUrl} className="w-14 h-14 text-xl" />
                <span className="face-ring" aria-hidden="true" />
              </span>
              <div className={`me-name flex-1 min-w-0 font-bold ${displayName.length > 9 ? 'max-sm:text-[13px]' : ''}`}><bdi>{displayName}</bdi></div>
              <dl className="flex gap-4 text-center shrink-0">
                {statCells.map(([label, value]) => (
                  <div key={label} className="flex flex-col-reverse">
                    <dt className="text-xs font-semibold">{label}</dt>
                    <dd className="text-lg font-bold leading-tight">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {me ? (
              <Suspense fallback={<p className="py-8 text-center font-semibold">{t('جاري التحميل...')}</p>}>
                <AccountPanel me={me} inDiscord={inDiscord} onChanged={onReloadMe} />
              </Suspense>
            ) : (
              <div role="alert" className="py-6 flex flex-col items-center gap-4 text-center font-semibold">
                {t('ما قدرنا نجيب بيانات حسابك')}
                <button type="button" onClick={onReloadMe} className="btn-sand h-11 px-5 rounded-xl text-sm font-bold cursor-pointer">
                  {t('حاول مرة ثانية')}
                </button>
              </div>
            )}
            <button
              type="button"
              data-testid="account-support"
              data-sound="open"
              onClick={() => onSupport('account')}
              className="lobby-quiet self-start min-h-11 px-2 -mx-2 -mt-2 rounded-lg flex items-center gap-1.5 text-sm font-bold cursor-pointer"
            >
              <LifeBuoy className="w-4 h-4 shrink-0" />
              {t('عندك مشكلة في حسابك؟')}
            </button>
          </>
        ) : section === 'support' ? null : (
          <div className="mt-auto pt-3 border-t-2 border-[var(--line)]">
            {resetting ? (
              <div role="group" aria-labelledby="reset-question" className="flex flex-col gap-3">
                <p id="reset-question" className="text-base font-bold leading-snug">
                  {t('ترجع كل الإعدادات مثل أول؟ حسابك وصوتك ما يتغيرون.')}
                </p>
                <div className="grid grid-cols-2 gap-2.5 mb-1">
                  <button type="button" autoFocus onClick={() => setResetting(false)} className="btn-sand h-12 rounded-xl text-base font-bold cursor-pointer">
                    {t('إلغاء')}
                  </button>
                  <button
                    type="button"
                    data-testid="settings-reset-yes"
                    onClick={() => {
                      forgetPicks();
                      save(DEFAULTS);
                      soundEngine.ambience.setLevel(0);
                      setResetting(false);
                    }}
                    className="btn-gold h-12 rounded-xl text-base font-bold cursor-pointer"
                  >
                    {t('رجّعها')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="-mx-2 flex text-sm font-bold">
                <button
                  type="button"
                  data-testid="settings-reset"
                  onClick={() => setResetting(true)}
                  className="lobby-quiet min-h-11 px-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  {t('رجّع كل الإعدادات')}
                </button>
              </div>
            )}
          </div>
        )}
        <MoreBelow />
      </div>
    </LobbyDialog>
  );
};
export default AccountSettingsModal;
