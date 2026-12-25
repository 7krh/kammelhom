import React from 'react';
import { useLiveResting } from '../../net/resting';
import { t } from '../../i18n';

/** Beside a button that needs the game server, while it is out of reach. The game keeps trying by itself. */
export const Resting: React.FC = () =>
  useLiveResting() ? (
    <p role="status" data-testid="live-resting" className="text-center text-sm font-bold text-[#f0c662] leading-relaxed">
      {t('اللعب المباشر متوقف شوي ويرجع قريب')}
    </p>
  ) : null;
