import React, { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isCalm } from './useMotion';

/** Where the rug of a screen lies, and how large it is. The menu has the small rug of that جلسة, or else the one in its picture. */
const rugOf = (table: string) => {
  const small = document.querySelector(`[data-testid="session-card-${table}"] .jalsa-rug`);
  const el = document.querySelector('.rug') ?? small ?? document.querySelector('.home-scene');
  const { left, top, width, height } = el?.getBoundingClientRect() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight };
  if (el?.matches('.rug, .jalsa-rug')) {
    // The small picture has the cushions around its rug
    return { x: left + width / 2, y: top + height / 2, size: Math.sqrt(width * height) * (el === small ? 0.45 : 1) };
  }
  // Sideways and in short windows the rug of the picture lies in its upper right corner
  const [x, y] = innerWidth < 640 ? [0.54, 0.49] : innerHeight < 600 || (innerWidth < 1024 && innerHeight < 900) ? [0.8, 0.3] : [0.54, 0.77];
  return { x: left + width * x, y: top + height * y, size: 0 };
};
type RugPlace = ReturnType<typeof rugOf>;

/** Lays the rug of the screen further away on the rug of the nearer one: the camera goes down to it, or back up. */
const aim = (far: RugPlace, near: RugPlace) => {
  const base = far.size && near.size ? Math.min(3, Math.max(1.2, near.size / far.size)) : 1.5;
  // A rug at the edge needs more zoom, or the edge of the picture would be seen. Past a third more it stops short of the other rug
  const cover = (from: number, to: number, end: number) => Math.max(to / Math.max(1, from), (end - to) / Math.max(1, end - from));
  const zoom = Math.min(base * 1.35, Math.max(base, cover(far.x, near.x, innerWidth), cover(far.y, near.y, innerHeight)));
  const pan = (from: number, to: number, end: number) => `${Math.min(0, Math.max(end * (1 - zoom), to - from * zoom))}px`;
  // Read first, then write: reading the size of the window after a change makes the browser work out the whole page again
  const x = pan(far.x, near.x, innerWidth);
  const y = pan(far.y, near.y, innerHeight);
  const { style } = document.documentElement;
  style.setProperty('--zoom', `${zoom}`);
  style.setProperty('--zoom-x', x);
  style.setProperty('--zoom-y', y);
};

/** How near to the rug a screen is. */
const DEPTH: Record<string, number> = { home: 0, ranked: 1, leagues: 1, room: 2, table: 3 };

interface ScreensProps {
  /** Which screen `children` is. */
  at: string;
  /** The جلسة that is entered or left. */
  table?: string;
  children: React.ReactElement;
}

/** Goes from one screen to the next (index.css). The old one stays until the browser has its picture, for a frame or two. */
export const Screens: React.FC<ScreensProps> = ({ at, table, children }) => {
  const [shown, setShown] = useState(at);
  const last = useRef(children);
  const lastTable = useRef('');
  const current = useRef<ViewTransition | null>(null);
  const goal = useRef(at);
  goal.current = at;
  if (shown === at) last.current = children;
  if (table) lastTable.current = table;

  useLayoutEffect(() => {
    if (shown === at) return;
    if (!document.startViewTransition || document.hidden) return setShown(at);
    const root = document.documentElement;
    const deeper = DEPTH[at] > DEPTH[shown];
    const toRug = Math.max(DEPTH[at], DEPTH[shown]) > 1;
    const going = isCalm() ? 'fade' : `${toRug ? 'rug' : 'page'}-${deeper ? 'in' : 'out'}`;
    root.dataset.going = going;
    const before = rugOf(lastTable.current);
    const moving = (current.current = document.startViewTransition(() => {
      flushSync(() => setShown(goal.current)); // it may have changed again
      const after = rugOf(lastTable.current);
      if (deeper) aim(before, after);
      else aim(after, before);
    }));
    moving.ready.catch(() => {}); // another one began, or the page was hidden: the new screen is there all the same
    // The browser gives a tap to the page and not to the button under its pictures: the pictures go, and the button gets it
    const press = () => {
      moving.skipTransition();
      const tap = ({ target, clientX, clientY }: MouseEvent) => {
        if (target !== root) return;
        void moving.finished.then(() => document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('button, a, input')?.click());
      };
      root.addEventListener('click', tap, { once: true });
    };
    root.addEventListener('pointerdown', press, { once: true });
    void moving.finished.finally(() => {
      root.removeEventListener('pointerdown', press);
      if (current.current === moving) delete root.dataset.going;
    });
  }, [at]);

  return last.current;
};
