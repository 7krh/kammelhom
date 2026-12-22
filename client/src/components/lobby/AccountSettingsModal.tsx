import React from 'react';
import { Check, Volume2, X } from 'lucide-react';
import { BALOOT_VOICE_ACTORS, VoiceActorId } from '../../audio/voiceActors';
import { soundEngine } from '../../audio/sounds';
import { UserAccount, UserPreferences } from '../../net/useGameSocket';
import { dir, t } from '../../i18n';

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
  open: boolean;
  account: UserAccount | null;
  fallbackName: string;
  fallbackAvatarUrl?: string;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onClose: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  open,
  account,
  fallbackName,
  fallbackAvatarUrl,
  onUpdatePrefs,
  onClose,
}) => {
  if (!open) return null;

  const displayName = account?.displayName || fallbackName || t('لاعب');
  const avatarUrl = account?.avatarUrl || fallbackAvatarUrl;
  const prefs: UserPreferences = account?.preferences ?? {
    voiceActor: 'Turki',
    sfxEnabled: true,
    voiceEnabled: true,
    defaultRuleMode: 'qayd',
    defaultTurnTimeoutSec: 15,
  };
  const stats = account?.stats ?? { played: 0, wins: 0, losses: 0 };

  return (
    <div
      dir={dir()}
      data-testid="account-settings-backdrop"
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        data-testid="account-settings-modal"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[26px] border-2 border-[#c9973a] shadow-2xl text-white"
        style={{
          background: 'linear-gradient(180deg, var(--night-500) 0%, var(--night-700) 100%)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/15 bg-black/20">
          <h2 className="text-lg font-bold text-[#fff3dd]">{t('الحساب والإعدادات')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-black/30 hover:bg-black/50 flex items-center justify-center cursor-pointer transition"
            aria-label={t('إغلاق')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5">
          {/* Discord Profile & Stats */}
          <div className="flex items-center gap-3.5 bg-black/25 rounded-2xl p-3.5 border border-white/10">
            <div className="w-14 h-14 rounded-full border-2 border-[#e5c998] bg-[var(--night-900)] overflow-hidden shrink-0 flex items-center justify-center">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-xl font-bold text-[#f3dfb9]">
                  {displayName.slice(0, 1)}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-white truncate">{displayName}</div>
              <div className="mt-1.5 flex items-center gap-3 text-xs font-semibold text-[#e6d3b3]">
                <span>{t('لعب:')} {stats.played}</span>
                <span className="text-emerald-300">{t('فوز:')} {stats.wins}</span>
                <span className="text-rose-300">{t('خسارة:')} {stats.losses}</span>
              </div>
            </div>
          </div>

          {/* Voice Actor Picker (8 named Baloot actors with live sample preview) */}
          <div>
            <div className="text-sm font-bold text-[#f5dfb8] mb-2.5">{t('صوتك في اللعب')}</div>
            <div className="grid grid-cols-2 gap-2">
              {BALOOT_VOICE_ACTORS.map((actor) => {
                const selected = prefs.voiceActor === actor;
                return (
                  <div
                    key={actor}
                    className={[
                      'flex items-center justify-between rounded-xl border px-3 py-2 transition',
                      selected
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f2e4cc] hover:bg-black/35',
                    ].join(' ')}
                  >
                    <button
                      type="button"
                      data-testid={`voice-select-${actor}`}
                      onClick={() => {
                        onUpdatePrefs({ voiceActor: actor });
                        soundEngine.previewVoice(actor);
                      }}
                      className="flex-1 flex items-center gap-2 text-right font-bold text-sm cursor-pointer"
                    >
                      <span
                        className={[
                          'w-5 h-5 rounded-full flex items-center justify-center border shrink-0',
                          selected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-white/30',
                        ].join(' ')}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span>{t(VOICE_LABELS_AR[actor])}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => soundEngine.previewVoice(actor)}
                      className={[
                        'w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition shrink-0',
                        selected
                          ? 'bg-amber-900/15 hover:bg-amber-900/25 text-slate-800'
                          : 'bg-white/10 hover:bg-white/20 text-amber-200',
                      ].join(' ')}
                      aria-label={t('استماع لصوت {0}', t(VOICE_LABELS_AR[actor]))}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Audio Channels */}
          <div>
            <div className="text-sm font-bold text-[#f5dfb8] mb-2">{t('الصوتيات')}</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="pref-sfx-toggle"
                onClick={() => onUpdatePrefs({ sfxEnabled: !prefs.sfxEnabled })}
                className={[
                  'py-2.5 px-3 rounded-xl border text-sm font-bold transition cursor-pointer',
                  prefs.sfxEnabled
                    ? 'bg-[#f7ead1] border-amber-400 text-slate-900'
                    : 'bg-black/25 border-white/15 text-slate-300',
                ].join(' ')}
              >
                {t('المؤثرات:')} {prefs.sfxEnabled ? t('مفعّلة') : t('مغلقة')}
              </button>
              <button
                type="button"
                data-testid="pref-voice-toggle"
                onClick={() => onUpdatePrefs({ voiceEnabled: !prefs.voiceEnabled })}
                className={[
                  'py-2.5 px-3 rounded-xl border text-sm font-bold transition cursor-pointer',
                  prefs.voiceEnabled
                    ? 'bg-[#f7ead1] border-amber-400 text-slate-900'
                    : 'bg-black/25 border-white/15 text-slate-300',
                ].join(' ')}
              >
                {t('الأصوات:')} {prefs.voiceEnabled ? t('مفعّلة') : t('مغلقة')}
              </button>
            </div>
          </div>
          {/* Gameplay Preferences (`تحديد شراء مسبق` & `تأكيد السوا`) */}
          <div>
            <div className="text-sm font-bold text-[#f5dfb8] mb-2">{t('خيارات اللعب')}</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="pref-bidding-predet-toggle"
                onClick={() =>
                  onUpdatePrefs({
                    biddingPredetermination: !prefs.biddingPredetermination,
                  })
                }
                className={[
                  'py-2.5 px-3 rounded-xl border text-sm font-bold transition cursor-pointer',
                  prefs.biddingPredetermination
                    ? 'bg-[#f7ead1] border-amber-400 text-slate-900'
                    : 'bg-black/25 border-white/15 text-slate-300',
                ].join(' ')}
              >
                {t('شراء مسبق:')} {prefs.biddingPredetermination ? t('مفعّل') : t('مغلق')}
              </button>
              <button
                type="button"
                data-testid="pref-sawa-confirm-toggle"
                onClick={() =>
                  onUpdatePrefs({
                    sawaConfirmation: !(prefs.sawaConfirmation ?? true),
                  })
                }
                className={[
                  'py-2.5 px-3 rounded-xl border text-sm font-bold transition cursor-pointer',
                  (prefs.sawaConfirmation ?? true)
                    ? 'bg-[#f7ead1] border-amber-400 text-slate-900'
                    : 'bg-black/25 border-white/15 text-slate-300',
                ].join(' ')}
              >
                {t('تأكيد السوا:')} {(prefs.sawaConfirmation ?? true) ? t('مفعّل') : t('مغلق')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
