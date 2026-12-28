import React from 'react';
import { useCalm } from '../animations/useMotion';

/** Where the coffee stands in each picture of the room, in % of the picture: the middle of every cup. */
const CUPS = {
  phone: [[21.2, 22.1], [27.6, 23], [32.9, 21.1]],
  wide: [[23.2, 56], [26.8, 55], [28.3, 49]],
  'home-phone': [[39.6, 68], [47.2, 67.6], [49.1, 65.4]],
  'home-wide': [[22.3, 80.1], [27.5, 80], [30.1, 76.7]],
};

/** Fresh coffee: a little steam that thins out as it cools. Lay it over the picture, at the same size. */
export const Steam: React.FC<{ room: keyof typeof CUPS }> = ({ room }) => {
  if (useCalm()) return null;
  return (
    <div className="steam" data-room={room}>
      {CUPS[room].map(([left, top], cup) => (
        <div key={cup} style={{ left: `${left}%`, top: `${top}%` }}>
          <i />
          <i />
        </div>
      ))}
    </div>
  );
};

/** The menu's room: steam over the table, and dust passing through the lamp light. */
export const HomeLife: React.FC = () => {
  if (useCalm()) return null;
  return (
    <>
      <div className="home-life home-life-phone"><Steam room="home-phone" /></div>
      <div className="home-life home-life-wide"><Steam room="home-wide" /></div>
      <div className="dust">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
    </>
  );
};
