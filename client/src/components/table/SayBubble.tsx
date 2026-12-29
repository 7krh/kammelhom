import React from 'react';
import { Callout } from '@kammelhom/engine';
import { dir, t } from '../../i18n';
import '../../styles/social.css';

/** What a player just said, with its tail on the side of the speaker. A suit at the end keeps its own colour. */
export const SayBubble: React.FC<{ callout: Callout; from: 'left' | 'right' | 'me'; className?: string }> = ({
  callout,
  from,
  className = '',
}) => {
  const [, words, suit] = /^(.*?)([♠♥♦♣]?)$/u.exec(t(callout.text))!;
  return (
    <div
      dir={dir()}
      data-from={from}
      className={`rounded-[22px] say say-from px-6 py-1 font-bold ${callout.kind === 'double' ? 'say-double' : ''} ${className}`}
    >
      <span>
        {words}
        <span className={suit === '♥' || suit === '♦' ? 'text-red-600' : ''}>{suit}</span>
      </span>
    </div>
  );
};
