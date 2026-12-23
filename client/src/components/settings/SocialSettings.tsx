import React from 'react';
import { useSettings } from '../../settings';
import { t } from '../../i18n';
import { Switch } from './SettingsParts';
import { ChannelVolume, type SectionProps } from './SoundSettings';
import { useMuted } from './useMuted';

export const SocialSettings: React.FC<SectionProps> = ({ prefs, onSave }) => {
  const { showEmotes, showChat } = useSettings();
  const muted = useMuted();
  return (
    <>
      <div>
        <Switch
          testId="pref-show-emotes"
          label={t('تعابير اللاعبين')}
          hint={t('تطلع عند اللاعب اللي أرسلها')}
          on={showEmotes}
          onChange={(on) => onSave({ showEmotes: on })}
        />
        <Switch
          testId="pref-show-chat"
          label={t('رسايل الدردشة')}
          hint={t('تطلع عند صاحبها، وتلقاها دايم في الدردشة')}
          on={showChat}
          onChange={(on) => onSave({ showChat: on })}
        />
      </div>
      <div className={`border-t-2 border-[var(--line)] pt-4 ${muted ? 'volume-off' : ''}`}>
        <ChannelVolume channel="social" prefs={prefs} onSave={onSave} />
      </div>
    </>
  );
};
