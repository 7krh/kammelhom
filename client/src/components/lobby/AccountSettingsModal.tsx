import React, { Suspense, lazy, useState } from 'react';
import type { Me } from '@kammelhom/engine';
import { Check, MessageSquareWarning, Volume2 } from 'lucide-react';
import { BALOOT_VOICE_ACTORS, VoiceActorId } from '../../audio/voiceActors';
import { soundEngine } from '../../audio/sounds';
import { UserAccount, UserPreferences } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Avatar, Choice, LobbyDialog, SiteLinks } from './LobbyParts';

const AccountPanel = lazy(() => import('../account/AccountPanel'));

const VOICE_LABELS_AR: Record<VoiceActorId, string> = {
  Turki: 'تركي',
  Majeed: 'مجيد',
  Ahmad: 'أحمد',
  Faisal: 'فيصل',
  Anod: 'العنود',
  Abeer: 'عبير',
  Sarah: 'سارة',
  Soad: 'سعاد',
};

interface AccountSettingsModalProps {
  /** Which half to show first. */
  tab: 'account' | 'settings';
  me: Me | null;
  inDiscord: boolean;
  onReloadMe: () => void;
  onReport: () => void;
  account: UserAccount | null;
  fallbackName: string;
  fallbackAvatarUrl?: string;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

const heading = 'text-sm font-bold text-[#d9c7a4] mb-1.5';

const Switch: React.FC<{
  testId: string;
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}> = ({ testId, label, on, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    data-testid={testId}
    onClick={() => onChange(!on)}
    className="lobby-switch w-full h-12 flex items-center justify-between rounded-lg text-base font-bold cursor-pointer border-b border-[var(--night-400)] last:border-0"
  >
    {label}
    <span
      className={`w-12 h-7 p-[3px] rounded-full flex transition-colors ${on ? 'bg-[#e3ac36] justify-end' : 'bg-[var(--night-900)] justify-start'}`}
    >
      <span className={`w-[22px] h-[22px] rounded-full ${on ? 'bg-[#f8ebcf]' : 'bg-[#a8977d]'}`} />
    </span>
  </button>
);

const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  tab: firstTab,
  me,
  inDiscord,
  onReloadMe,
  onReport,
  account,
  fallbackName,
  fallbackAvatarUrl,
  onUpdatePrefs,
  onClose,
}) => {
  const [tab, setTab] = useState(firstTab);
  const displayName = me?.name || t(account?.displayName || fallbackName || 'لاعب');
  const avatarUrl = me?.avatarUrl || account?.avatarUrl || fallbackAvatarUrl;
  const prefs: UserPreferences = account?.preferences ?? {
    voiceActor: 'Turki',
    sfxEnabled: true,
    voiceEnabled: true,
    defaultRuleMode: 'qayd',
    defaultTurnTimeoutSec: 15,
  };
  const stats = account?.stats ?? { played: 0, wins: 0, losses: 0 };

  const statCells = [
    [t('لعب'), stats.played],
    [t('فوز'), stats.wins],
    [t('خسارة'), stats.losses],
  ];

  return (
    <LobbyDialog
      title={t('الحساب والإعدادات')}
      testId="account-settings-modal"
      backdropTestId="account-settings-backdrop"
      maxWidth="max-w-md"
      onClose={onClose}
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <Avatar name={displayName} url={avatarUrl} className="w-14 h-14 text-xl" />
          <div className="flex-1 min-w-0 text-base font-bold truncate">{displayName}</div>
          <dl className="flex gap-4 text-center shrink-0">
            {statCells.map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-xs font-semibold text-[#d9c7a4]">{label}</dt>
                <dd className="text-lg font-bold leading-tight">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Choice data-testid="settings-tab" selected={tab === 'settings'} onClick={() => setTab('settings')}>
            {t('الإعدادات')}
          </Choice>
          <Choice data-testid="account-tab" selected={tab === 'account'} onClick={() => setTab('account')}>
            {t('الحساب')}
          </Choice>
        </div>

        {tab === 'account' ? (
          me ? (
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
          )
        ) : (
          <>
            <div role="group" aria-label={t('صوتك في اللعب')}>
              <h3 className={heading}>{t('صوتك في اللعب')}</h3>
              <div className="grid grid-cols-2 gap-2">
                {BALOOT_VOICE_ACTORS.map((actor) => {
                  const selected = prefs.voiceActor === actor;
                  return (
                    <div
                      key={actor}
                      data-selected={selected}
                      className="lobby-choice flex items-center rounded-xl text-sm font-bold"
                    >
                      <button
                        type="button"
                        data-testid={`voice-select-${actor}`}
                        aria-pressed={selected}
                        onClick={() => {
                          onUpdatePrefs({ voiceActor: actor });
                          soundEngine.previewVoice(actor);
                        }}
                        className="lobby-switch flex-1 h-11 ps-3 rounded-xl flex items-center gap-2 cursor-pointer"
                      >
                        {selected && <Check className="w-4 h-4" />}
                        {t(VOICE_LABELS_AR[actor])}
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEngine.previewVoice(actor)}
                        className="lobby-switch w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
                        aria-label={t('استماع لصوت {0}', t(VOICE_LABELS_AR[actor]))}
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className={heading}>{t('الصوتيات')}</h3>
              <Switch
                testId="pref-sfx-toggle"
                label={t('المؤثرات')}
                on={prefs.sfxEnabled}
                onChange={(sfxEnabled) => onUpdatePrefs({ sfxEnabled })}
              />
              <Switch
                testId="pref-voice-toggle"
                label={t('الأصوات')}
                on={prefs.voiceEnabled}
                onChange={(voiceEnabled) => onUpdatePrefs({ voiceEnabled })}
              />
            </div>

            <div>
              <h3 className={heading}>{t('خيارات اللعب')}</h3>
              <Switch
                testId="pref-bidding-predet-toggle"
                label={t('شراء مسبق')}
                on={prefs.biddingPredetermination ?? false}
                onChange={(biddingPredetermination) => onUpdatePrefs({ biddingPredetermination })}
              />
              <Switch
                testId="pref-sawa-confirm-toggle"
                label={t('تأكيد السوا')}
                on={prefs.sawaConfirmation ?? true}
                onChange={(sawaConfirmation) => onUpdatePrefs({ sawaConfirmation })}
              />
            </div>

            <button
              type="button"
              data-testid="settings-report"
              onClick={onReport}
              className="btn-sand h-12 mb-1 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageSquareWarning className="w-5 h-5" />
              {t('بلاغ أو اقتراح')}
            </button>
          </>
        )}
        {!inDiscord && <SiteLinks className="-my-2 text-[#d9c7a4]" />}
      </div>
    </LobbyDialog>
  );
};
export default AccountSettingsModal;
