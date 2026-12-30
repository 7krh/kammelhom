import React, { useEffect, useRef, useState } from 'react';
import { useCalm } from '../animations/useMotion';
import { HOME_VIEWS, type Piece } from './homeScene';

/** What lives in the pictures of the table, in stage px from the middle of the rug: the middle of the coals, how wide the ring of stones is, and the full cups. */
const CAMPS = {
  phone: { fire: [-296, -618], ring: 300, cups: [[-414, 481], [-353, 488]] },
  wide: { fire: [-688, 442], ring: 313, cups: [[-829, -182], [-773, -177]] },
};

/** Fresh coffee: a little steam that thins out as it cools. */
const Steam: React.FC<{ cups: number[][]; unit: '%' | 'px' }> = ({ cups, unit }) => (
  <div className="steam">
    {cups.map(([left, top], cup) => (
      <div key={cup} className="film" style={{ left: left + unit, top: top + unit }}>
        <i />
      </div>
    ))}
  </div>
);

/**
 * The camp around the table: the heat wanders through the coals, thin smoke rises, and the coffee steams once when a round starts. After
 * three quarters of a minute only a still glow is left; a new round wakes it. Its zero is the middle of the rug, in stage px.
 */
export const CampLife: React.FC<{ room: keyof typeof CAMPS }> = ({ room }) => {
  const calm = useCalm();
  const { fire, ring, cups } = CAMPS[room];
  return (
    <div className="camp" data-room={room} data-calm={calm || undefined}>
      <div className="fire" style={{ left: fire[0], top: fire[1], width: ring }}>
        <div className="fire-light" />
        <div className="fire-embers"><i /><i /><i /></div>
        {!calm && <div className="fire-smoke film"><i /></div>}
      </div>
      {!calm && <Steam cups={cups} unit="px" />}
    </div>
  );
};

type View = keyof typeof HOME_VIEWS;
const VIEWS = Object.keys(HOME_VIEWS) as View[];

const piece = ([left, top, width, height, size, x, y]: Piece): React.CSSProperties => ({
  left: `${left}%`,
  top: `${top}%`,
  width: `${width}%`,
  height: `${height}%`,
  backgroundSize: `${size}% auto`,
  backgroundPosition: `${x}% ${y}%`,
});

/** The camp is there before anything moves in it. A picture that does not come must not hide the rest. */
const loaded = (name: string) => {
  const image = new Image();
  image.fetchPriority = 'high';
  image.src = `assets/look/${name}.webp`;
  return image.decode().catch(() => undefined);
};

let camp: Promise<unknown> = Promise.resolve();
/** The picture of the menu has come. At once where there is no menu. */
export const campReady = () => camp;

/** The cards are thrown once per visit; whoever comes back finds them lying there. */
let thrown = false;

/**
 * The camp behind the menu: the fire burns and lights what stands around it, the coffee steams, dust passes through the
 * low sun, and at the first look six cards are thrown on the rug. CSS shows the view that belongs to the window.
 */
export const HomeScene: React.FC = () => {
  const calm = useCalm();
  const scene = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState<'wait' | 'camp' | 'throw' | 'still'>(thrown ? 'still' : 'wait');

  useEffect(() => {
    if (thrown) return;
    let gone = false;
    let timer = 0;
    const view = [...scene.current!.querySelectorAll<HTMLElement>('[data-view]')].find((v) => v.offsetWidth)?.dataset.view ?? 'strip';
    camp = loaded(`home-${view}`);
    void camp.then(() => !gone && setCards((now) => (now === 'wait' ? 'camp' : now)));
    void Promise.all([camp, loaded(`home-${view}-live`)]).then(() => {
      if (gone) return;
      thrown = true;
      setCards('throw');
      timer = window.setTimeout(() => setCards('still'), 2000);
    });
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <>
    {cards !== 'still' && <div className="home-first" aria-hidden="true" />}
    <div ref={scene} className="home-scene" aria-hidden="true" data-cards={cards} data-calm={calm || undefined}>
      {VIEWS.map((name) => {
        const { cards: lying, glow, fire, cups } = HOME_VIEWS[name];
        const [left, top, width, height] = fire;
        return (
          <div key={name} className="home-life" data-view={name}>
            <i className="home-glow" style={piece(glow)} />
            <div className="home-fire film" style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}><i /></div>
            {lying.map(({ shadow, card, from: [x, y] }, i) => (
              <div key={i} className="home-card" style={{ '--x': `${x}%`, '--y': `${y}%`, '--turn': `${i % 2 ? 70 : -55}deg`, '--at': `${240 + i * 120}ms` } as React.CSSProperties}>
                <i style={piece(shadow)} />
                <i style={piece(card)} />
              </div>
            ))}
            {!calm && <Steam cups={cups} unit="%" />}
          </div>
        );
      })}
      {!calm && <div className="dust">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>}
    </div>
    </>
  );
};
