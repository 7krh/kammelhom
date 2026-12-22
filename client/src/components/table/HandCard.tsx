import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import {
  CARD_ID_ATTR,
  centerOf,
  stageScaleOf,
} from '../../animations/cardMotion';
import { PlayingCard } from '../cards/PlayingCard';
import { dir, t } from '../../i18n';

const DRAG_START_PX = 8;
/** How far up (design px) a card must be dragged to count as played. */
const DRAG_PLAY_DISTANCE = 120;

interface HandCardProps {
  card: Card;
  x: number;
  y: number;
  rot: number;
  zIndex: number;
  width: number;
  height: number;
  dealDelayMs: number;
  isTrump: boolean;
  canClick: boolean;
  dimmed: boolean;
  /** Chosen before the turn; waits raised with a gold edge. */
  queued: boolean;
  /** Sent to the server; stays where it was released until the table copy takes over. */
  sent: boolean;
  onPlay: () => void;
}

/** One card in the viewer's fan: dealt from the table, slides to its place, tap or drag up to play. */
export const HandCard: React.FC<HandCardProps> = ({
  card,
  x,
  y,
  rot,
  zIndex,
  width,
  height,
  dealDelayMs,
  isTrump,
  canClick,
  dimmed,
  queued,
  sent,
  onPlay,
}) => {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; scale: number; active: boolean } | null>(
    null
  );
  const suppressClick = useRef(false);
  const sentRef = useRef(sent);
  sentRef.current = sent;

  useLayoutEffect(() => {
    const el = bodyRef.current;
    const table = document.querySelector('[data-testid="playground-container"]');
    if (!el || !table) return;
    const scale = stageScaleOf(el);
    const from = centerOf(table);
    const to = centerOf(el);
    const dx = (from.x - to.x) / scale;
    const dy = (from.y - to.y) / scale;
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(0.6) rotate(-14deg)`, opacity: 0 },
        { opacity: 1, offset: 0.12 },
        { transform: `translate(${dx * 0.12}px, ${dy * 0.12 - 14}px) scale(1.03)`, offset: 0.78 },
        { transform: 'none', opacity: 1 },
      ],
      {
        duration: 340,
        delay: dealDelayMs,
        fill: 'backwards',
        easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)',
      }
    );
    return () => anim.cancel();
    // The deal flight runs once, when the card first enters the hand.
  }, []);

  const settle = () => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.transition = 'transform 260ms cubic-bezier(0.2, 1.3, 0.4, 1)';
    el.style.transform = '';
  };

  // A rejected play returns the card to the fan.
  useLayoutEffect(() => {
    if (!sent) settle();
  }, [sent]);

  const onPointerDown = (e: React.PointerEvent) => {
    suppressClick.current = false;
    if (!canClick || e.button !== 0) return;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      scale: stageScaleOf(e.currentTarget),
      active: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = bodyRef.current;
    if (!d || d.id !== e.pointerId || !el) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      d.active = true;
      suppressClick.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      el.style.transition = 'none';
      e.currentTarget.classList.add('card-dragging');
    }
    const ready = -dy / d.scale > DRAG_PLAY_DISTANCE;
    el.style.transform = `translate(${dx / d.scale}px, ${dy / d.scale}px) rotate(${-rot}deg) scale(${ready ? 0.94 : 1.04})`;
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.classList.remove('card-dragging');
    if (!d.active) return;
    const draggedUp = (d.y - e.clientY) / d.scale;
    if (e.type === 'pointerup' && canClick && draggedUp > DRAG_PLAY_DISTANCE) onPlay();
    // A live play is marked `sent` on the next render; anything else goes back to the fan.
    window.setTimeout(() => {
      if (!sentRef.current) settle();
    }, 30);
  };

  return (
    <div
      className="absolute bottom-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        left: `calc(50% - ${width / 2}px)`,
        width,
        height,
        zIndex,
        touchAction: canClick ? 'none' : undefined,
        transform: `translate(${x}px, ${y - (queued ? 44 : sent ? 24 : 0)}px) rotate(${rot}deg)`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={(e) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.stopPropagation();
      }}
    >
      <div
        ref={bodyRef}
        {...{ [CARD_ID_ATTR]: card.id }}
        className="card-dealt"
        style={{ width, height, '--deal-delay': `${dealDelayMs}ms` } as React.CSSProperties}
      >
        <PlayingCard
          card={card}
          flipOnEnter
          isTrump={isTrump}
          selectable={canClick && !queued}
          dimmed={dimmed}
          onClick={canClick ? onPlay : undefined}
          className={queued ? 'card-queued' : ''}
          style={{ width, height }}
        />
      </div>
      {queued && (
        <span
          dir={dir()}
          data-testid="queued-card-tag"
          className="animate-pop-in pointer-events-none absolute -top-5 left-2 whitespace-nowrap rounded-full border-2 border-amber-100 bg-gradient-to-b from-amber-300 to-amber-500 px-3.5 py-0.5 text-[19px] font-bold text-amber-950 shadow-lg"
        >
          {t('جاهزة')}
        </span>
      )}
    </div>
  );
};
