import React from 'react';
import { useSettings } from '../../settings';
import { t } from '../../i18n';
import { Choice, Options } from '../lobby/LobbyParts';
import { Hint, Switch } from './SettingsParts';
import type { SectionProps } from './SoundSettings';

export const PlaySettings: React.FC<SectionProps> = ({ prefs, onSave }) => {
  const { cardTaps, showEmotes, showChat } = useSettings();
  return (
    <>
      <div className="flex flex-col gap-2">
        <Options label={t('لعب الورقة')} className="grid-cols-2">
          <Choice data-testid="card-taps-1" selected={cardTaps === 1} onClick={() => onSave({ cardTaps: 1 })} className="h-12">
            {t('ضغطة وحدة')}
          </Choice>
          <Choice data-testid="card-taps-2" selected={cardTaps === 2} onClick={() => onSave({ cardTaps: 2 })} className="h-12">
            {t('ضغطتين')}
          </Choice>
        </Options>
        <Hint>{cardTaps === 1 ? t('الورقة تنلعب من أول ضغطة') : t('الأولى ترفع الورقة، والثانية تلعبها')}</Hint>
      </div>
      <div className="border-t-2 border-[var(--line)] pt-1">
        <Switch
          testId="pref-bidding-predet-toggle"
          label={t('شراء مسبق')}
          hint={t('تختار شراك قبل ما يجي دورك')}
          on={prefs.biddingPredetermination ?? false}
          onChange={(biddingPredetermination) => onSave({ biddingPredetermination })}
        />
        <Switch
          testId="pref-sawa-confirm-toggle"
          label={t('تأكيد السوا')}
          hint={t('نسألك قبل ما ينطلب السوا')}
          on={prefs.sawaConfirmation ?? true}
          onChange={(sawaConfirmation) => onSave({ sawaConfirmation })}
        />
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
    </>
  );
};
