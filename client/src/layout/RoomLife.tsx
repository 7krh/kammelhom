import React from 'react';
import { useCalm } from '../animations/useMotion';

/** Where the coffee stands in each picture of the menu, in % of the picture: the middle of every cup. */
const CUPS = {
  phone: [[89.2, 44.1], [95.8, 44.2], [90.5, 42.7]],
  wide: [[35.3, 66.9], [40, 67.1], [38.9, 64.2]],
};
/** What lives in the pictures of the table, in stage px from the middle of the rug: the middle of the coals, how wide the ring of stones is, and the full cups. */
const CAMPS = {
  phone: { fire: [-296, -618], ring: 300, cups: [[-414, 481], [-353, 488]] },
  wide: { fire: [-688, 442], ring: 313, cups: [[-829, -182], [-773, -177]] },
};

/** Fresh coffee: a little steam that thins out as it cools. */
const Steam: React.FC<{ cups: number[][]; unit: '%' | 'px' }> = ({ cups, unit }) => (
  <div className="steam">
    {cups.map(([left, top], cup) => (
      <div key={cup} style={{ left: left + unit, top: top + unit }}>
        <i />
        <i />
      </div>
    ))}
  </div>
);

/**
 * The camp around the table: the glow of the fire with thin smoke, and the coffee steams once when a round starts. After
 * a minute and a half only a still glow is left; a new round wakes it. Its zero is the middle of the rug, in stage px.
 */
export const CampLife: React.FC<{ room: keyof typeof CAMPS }> = ({ room }) => {
  const calm = useCalm();
  const { fire, ring, cups } = CAMPS[room];
  return (
    <div className="camp" data-room={room} data-calm={calm || undefined}>
      <div className="fire" style={{ left: fire[0], top: fire[1], width: ring }}>
        <div className="fire-light" />
        <div className="fire-coals" />
        {!calm && <><div className="fire-smoke" /><div className="fire-smoke" /></>}
      </div>
      {!calm && <Steam cups={cups} unit="px" />}
    </div>
  );
};

/** The menu's camp: steam over the cups, and dust passing through the low sun. */
export const HomeLife: React.FC = () => {
  if (useCalm()) return null;
  return (
    <>
      <div className="home-life home-life-phone"><Steam cups={CUPS.phone} unit="%" /></div>
      <div className="home-life home-life-wide"><Steam cups={CUPS.wide} unit="%" /></div>
      <div className="dust">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
    </>
  );
};
