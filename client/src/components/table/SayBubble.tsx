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
      className={`relative rounded-2xl say px-6 py-1 font-bold ${callout.kind === 'double' ? 'say-double' : ''} ${className}`}
    >
      {callout.kind !== 'info' && (
        <img
          src="/assets/fx/star-glow.webp"
          alt=""
          draggable={false}
          className="pointer-events-none absolute -inset-4 w-[calc(100%+32px)] h-[calc(100%+32px)] max-w-none object-contain animate-word-burst"
        />
      )}
      <span className="relative z-10">
        {words}
        <span className={suit === '♥' || suit === '♦' ? 'text-red-600' : ''}>{suit}</span>
      </span>
    </div>
  );
};
