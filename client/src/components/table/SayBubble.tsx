import React from 'react';
import { Callout } from '@kammelhom/engine';
import { dir, t } from '../../i18n';

/** What a player just said. A suit at the end keeps its own colour. */
export const SayBubble: React.FC<{ callout: Callout; className?: string }> = ({
  callout,
  className = '',
}) => {
  const [, words, suit] = /^(.*?)([♠♥♦♣]?)$/u.exec(t(callout.text))!;
  return (
    <div
      dir={dir()}
      className={`rounded-[18px] say px-6 py-1 font-bold ${callout.kind === 'double' ? 'say-double' : ''} ${className}`}
    >
      <span>
        {words}
        <span className={suit === '♥' || suit === '♦' ? 'text-red-600' : ''}>{suit}</span>
      </span>
    </div>
  );
};
