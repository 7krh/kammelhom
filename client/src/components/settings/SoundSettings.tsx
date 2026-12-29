import React, { useState, useSyncExternalStore } from 'react';
import { DEFAULT_TABLE_PREFERENCES } from '@kammelhom/engine';
import { Flame, Layers, MessageSquareQuote, Pointer, Smile, Volume2, VolumeX, type IconType } from '../Icons';
import { soundEngine } from '../../audio/sounds';
import { BALOOT_VOICE_ACTORS } from '../../audio/voiceActors';
import type { UserPreferences } from '../../net/useGameSocket';
import { applySettings, useSettings } from '../../settings';
import { t } from '../../i18n';
import { Choice } from '../lobby/LobbyParts';
import { HEADING, Hint, Switch } from './SettingsParts';
import { VolumeSlider } from './VolumeSlider';
import { toggleMuted, useMuted } from './useMuted';

export interface SectionProps {
  prefs: UserPreferences;
  onSave: (patch: Partial<UserPreferences>) => void;
}

const CHANNELS = {
  effects: { key: 'effectsVolume', flag: 'sfxEnabled', label: 'المؤثرات', Icon: Layers },
  voice: { key: 'voiceVolume', flag: 'voiceEnabled', label: 'أصوات اللاعبين', Icon: MessageSquareQuote },
  social: { key: 'socialVolume', flag: null, label: 'التعابير والدردشة', Icon: Smile },
  button: { key: 'buttonVolume', flag: null, label: 'الأزرار', Icon: Pointer },
} as const;
type Channel = keyof typeof CHANNELS;

/** How loud a kind without a switch of its own was before it went to zero. */
const loudBefore: Partial<Record<Channel, number>> = {};

interface LoudnessProps {
  id: string;
  label: string;
  Icon: IconType;
  /** Zero when it is off. */
  level: number;
  onToggle: () => void;
  onSlide: (level: number) => void;
  onDone: (level: number, before: number) => void;
}

const Loudness: React.FC<LoudnessProps> = ({ id, label, Icon, level, onToggle, onSlide, onDone }) => (
  <div className="flex items-end gap-3">
    <button
      type="button"
      data-testid={`${id}-switch`}
      aria-pressed={level > 0}
      aria-label={label}
      onClick={onToggle}
      className={`${level > 0 ? 'btn-sand' : 'btn-night'} w-12 h-12 mb-0.5 rounded-xl shrink-0 flex items-center justify-center cursor-pointer`}
    >
      {level > 0 ? <Icon className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
    </button>
    <div className="flex-1 min-w-0">
      <div className="flex justify-between gap-2 text-base font-bold leading-tight">
        {label}
        <span className={level > 0 ? 'tabular-nums' : 'text-[#d9c7a4]'}>{level > 0 ? level : t('مقفل')}</span>
      </div>
      <VolumeSlider testId={id} label={label} value={level} onSlide={onSlide} onDone={onDone} />
    </div>
  </div>
);

export const ChannelVolume: React.FC<SectionProps & { channel: Channel }> = ({ channel, prefs, onSave }) => {
  const { key, flag, label, Icon } = CHANNELS[channel];
  const volume = useSettings()[key];
  const [sliding, setSliding] = useState<number | null>(null);
  const on = flag === null || prefs[flag];

  /** With a switch, zero only turns it off, and the loudness stays as it was. */
  const save = (level: number, before: number) => {
    if (level === 0 && before > 0) loudBefore[channel] = before;
    if (flag === null) return onSave({ [key]: level });
    onSave(level === 0 ? { [flag]: false, [key]: before || volume } : { [flag]: true, [key]: level });
  };
  const hear = () => (channel === 'voice' ? soundEngine.previewVoice(prefs.voiceActor) : soundEngine.preview(channel));

  const level = sliding ?? (on ? volume : 0);
  return (
    <Loudness
      id={`volume-${channel}`}
      label={t(label)}
      Icon={Icon}
      level={level}
      onToggle={() => {
        if (level > 0) return save(0, level);
        save((flag && volume) || loudBefore[channel] || DEFAULT_TABLE_PREFERENCES[key], 0);
        hear();
      }}
      onSlide={(next) => {
        setSliding(next);
        applySettings({ [key]: next });
      }}
      onDone={(next, before) => {
        setSliding(null);
        save(next, before);
        if (next > 0) hear();
      }}
    />
  );
};

const MasterVolume: React.FC<Pick<SectionProps, 'onSave'>> = ({ onSave }) => {
  const { masterVolume } = useSettings();
  const muted = useMuted();
  const [sliding, setSliding] = useState<number | null>(null);
  return (
    <Loudness
      id="volume-master"
      label={t('كل الأصوات')}
      Icon={Volume2}
      level={sliding ?? (muted ? 0 : masterVolume)}
      onToggle={() => {
        if (muted && masterVolume === 0) onSave({ masterVolume: DEFAULT_TABLE_PREFERENCES.masterVolume });
        toggleMuted();
      }}
      onSlide={(next) => {
        setSliding(next);
        applySettings({ masterVolume: next });
      }}
      onDone={(next, before) => {
        setSliding(null);
        soundEngine.setMuted(next === 0);
        onSave({ masterVolume: next || before || masterVolume || DEFAULT_TABLE_PREFERENCES.masterVolume });
        if (next > 0) soundEngine.preview('master');
      }}
    />
  );
};

/** What the fire goes to when it is switched on: its last loudness, or this. */
let fireBefore = 70;

/** The fire is there to be heard while it is set, so it needs no sample. */
const AmbienceVolume: React.FC = () => {
  const { ambience } = soundEngine;
  const level = useSyncExternalStore(ambience.onLevel, () => ambience.level);
  const slide = (next: number) => {
    soundEngine.unlock();
    ambience.setLevel(next);
  };
  return (
    <Loudness
      id="volume-ambience"
      label={t('نار الجلسة')}
      Icon={Flame}
      level={level}
      onToggle={() => {
        if (level > 0) fireBefore = level;
        slide(level > 0 ? 0 : fireBefore);
      }}
      onSlide={slide}
      onDone={(next, before) => {
        if (next === 0 && before > 0) fireBefore = before;
        slide(next);
      }}
    />
  );
};

/** Computers have the function too, but nothing that shakes. */
const canVibrate = () => 'vibrate' in navigator && window.matchMedia('(pointer: coarse)').matches;

export const SoundSettings: React.FC<SectionProps> = ({ prefs, onSave }) => {
  const { turnAlert, vibration } = useSettings();
  const muted = useMuted();
  return (
    <>
      <div className="flex flex-col gap-4">
        <MasterVolume onSave={onSave} />
        <div
          className={`pt-4 border-t-2 border-[var(--line)] grid gap-x-6 gap-y-3 short:sm:grid-cols-2 ${muted ? 'volume-off' : ''}`}
        >
          {(Object.keys(CHANNELS) as Channel[]).map((channel) => (
            <ChannelVolume key={channel} channel={channel} prefs={prefs} onSave={onSave} />
          ))}
          <div className="short:sm:col-span-2">
            <AmbienceVolume />
          </div>
        </div>
      </div>

      <div className="border-t-2 border-[var(--line)] pt-1">
        <Switch testId="pref-turn-alert" label={t('تنبيه دورك')} on={turnAlert} onChange={(on) => onSave({ turnAlert: on })} />
        {canVibrate() && (
          <Switch
            testId="pref-vibration"
            label={t('الاهتزاز')}
            on={vibration}
            onChange={(on) => {
              onSave({ vibration: on });
              soundEngine.vibrate('land'); // felt only if it is on now
            }}
          />
        )}
      </div>

      <div role="group" aria-label={t('صوتك في اللعب')}>
        <h3 className={HEADING}>{t('صوتك في اللعب')}</h3>
        <Hint>{t('اضغط على صوت تسمعه ويصير لك')}</Hint>
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {BALOOT_VOICE_ACTORS.map((actor, i) => (
            <Choice
              key={actor}
              data-testid={`voice-select-${actor}`}
              selected={prefs.voiceActor === actor}
              onClick={() => {
                if (prefs.voiceActor !== actor) onSave({ voiceActor: actor });
                soundEngine.previewVoice(actor);
              }}
              className="h-12 whitespace-nowrap"
            >
              {t('صوت {0}', i + 1)}
            </Choice>
          ))}
        </div>
      </div>
    </>
  );
};
