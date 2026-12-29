import React from 'react';

/** What a hit throws out of the wool, by hand so it never looks like a ring: angle, how far, curl, and yarn. */
const TUFTS = [
  [-74, 262, 150, 'red'], [-38, 226, -120, 'cream'], [-8, 236, 90, 'dark'], [34, 214, -160, 'red'], [98, 206, 130, 'gold'], [146, 226, -90, 'red'], [190, 276, 170, 'cream'],
  [222, 236, -140, 'dark'], [14, 268, 120, 'cream'], [166, 218, -110, 'gold'], [-100, 232, -170, 'red'], [60, 244, 100, 'dark'], [-22, 282, -130, 'gold'], [-126, 274, 140, 'cream'],
] as const;

/** `wider`: how much further a long thing throws them sideways. `size`: larger yarn, thrown as much further. */
export const Tufts: React.FC<{ count: number; delayMs: number; wider?: number; size?: number }> = ({ count, delayMs, wider = 0, size = 1 }) => (
  <>
    {TUFTS.slice(0, count).map(([angle, far, curl, yarn]) => (
      <i
        key={angle}
        className="seal-tuft"
        data-yarn={yarn}
        style={{ rotate: `${angle}deg`, scale: size, '--far': `${far + Math.abs(Math.cos((angle * Math.PI) / 180)) * wider}px`, '--curl': `${curl}deg`, animationDelay: `${delayMs}ms` } as React.CSSProperties}
      />
    ))}
  </>
);
