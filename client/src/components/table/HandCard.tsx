import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import {
  CARD_ID_ATTR,
  dealFrom,
  measureThenMove,
  stageScaleOf,
} from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { PlayingCard, lampOn } from '../cards/PlayingCard';

const DRAG_START_PX = 8;
/** How far up (design px) a card must be dragged to count as played. */
const DRAG_PLAY_DISTANCE = 120;
/** How much of its height a chosen card stands out of the fan. */
const LIFT = 0.45;
/** It can be interrupted anywhere. */
const MOVE = 'transform 220ms var(--ease-out)';

interface HandCardProps {
  card: Card;
  x: number;
  y: number;
  rot: number;
  zIndex: number;
  width: number;
  height: number;
  dealDelayMs: number;
  canClick: boolean;
  dimmed: boolean;
  /** `raised` after the first tap; `queued` turns yellow and is played by itself. */
  state: 'none' | 'raised' | 'queued';
  /** Lies on the table already; keeps its place here in case the server says no. */
  sent: boolean;
  onTap: () => void;
  /** One tap plays it: the press only raises it, and letting go is the tap. */
  tapPlays: boolean;
  /** Dragged up and let go. True if the card went to the table. */
  onThrow: () => boolean;
}

/** One card in the viewer's fan: dealt from the table, slides to its place, answers taps and drags. */
export const HandCard: React.FC<HandCardProps> = ({
  card,
  x,
  y,
  rot,
  zIndex,
  width,
  height,
  dealDelayMs,
  canClick,
  dimmed,
  state,
  sent,
  onTap,
  tapPlays,
  onThrow,
}) => {
  const slotRef = useRef<HTMLDivElement | null>(null);
  /** Carries the lift and the drag. */
  const bodyRef = useRef<HTMLDivElement | null>(null);
  /** Straightens the card while it is dragged. */
  const tiltRef = useRef<HTMLDivElement | null>(null);
  const dealRef = useRef<HTMLDivElement | null>(null);
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    scale: number;
    /** The press itself raised the card, so letting go is not a second tap. */
    done: boolean;
    /** Where the finger and the card were when the drag began. */
    drag: { x: number; y: number; cardX: number; cardY: number } | null;
  } | null>(null);
  const pointerClick = useRef(false);
  const deal = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const el = dealRef.current;
    if (!el) return;
    const callOff = measureThenMove(() => () => {
      deal.current = dealFrom(el, rot, 0, dealDelayMs, isCalm());
    });
    return () => {
      callOff();
      deal.current?.cancel();
    };
    // The deal flight runs once, when the card first enters the hand.
  }, []);

  /** Back to its place in the fan, from wherever it is now. */
  const rest = () => {
    if (!bodyRef.current || !tiltRef.current) return;
    bodyRef.current.style.transition = MOVE;
    bodyRef.current.style.transform = `translate(0px, ${state === 'none' ? 0 : -height * LIFT}px)`;
    tiltRef.current.style.transform = '';
  };

  // Also brings back a card the server refused.
  useLayoutEffect(() => {
    if (!sent && !press.current?.drag) rest();
  }, [state, sent]);

  const onPointerDown = (e: React.PointerEvent) => {
    // Not while it is still being dealt
    if (!canClick || e.button !== 0 || press.current || deal.current?.playState === 'running') return;
    pointerClick.current = true;
    press.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      scale: stageScaleOf(e.currentTarget),
      done: state === 'none' && !tapPlays,
      drag: null,
    };
    if (state !== 'none') return;
    if (!tapPlays) onTap();
    else if (bodyRef.current) {
      bodyRef.current.style.transition = MOVE;
      bodyRef.current.style.transform = `translate(0px, ${-height * LIFT}px)`;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    const body = bodyRef.current;
    if (!p || p.id !== e.pointerId || !body || !tiltRef.current) return;
    if (!p.drag) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START_PX) return;
      const now = new DOMMatrix(getComputedStyle(body).transform);
      p.drag = { x: e.clientX, y: e.clientY, cardX: now.e, cardY: now.f };
      slotRef.current?.setPointerCapture(e.pointerId);
      slotRef.current?.classList.add('card-dragging');
      body.style.transition = 'none';
    }
    // The fan slot is turned, the finger is not
    const a = (rot * Math.PI) / 180;
    const dx = (e.clientX - p.drag.x) / p.scale;
    const dy = (e.clientY - p.drag.y) / p.scale;
    const bx = p.drag.cardX + dx * Math.cos(a) + dy * Math.sin(a);
    const by = p.drag.cardY - dx * Math.sin(a) + dy * Math.cos(a);
    body.style.transform = `translate(${bx}px, ${by}px)`;
    const ready = (p.y - e.clientY) / p.scale > DRAG_PLAY_DISTANCE;
    tiltRef.current.style.transform = `rotate(${-rot}deg) scale(${ready ? 0.94 : 1.04})`;
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    slotRef.current?.classList.remove('card-dragging');
    const released = e.type === 'pointerup' && canClick;
    if (!p.drag) {
      if (released && !p.done) onTap();
      if (tapPlays) rest();
      return;
    }
    const thrown = released && (p.y - e.clientY) / p.scale > DRAG_PLAY_DISTANCE && onThrow();
    if (!thrown) rest();
  };

  return (
    <div
      ref={slotRef}
      data-hand-slot
      data-lifted={state !== 'none' || undefined}
      className="absolute bottom-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        left: `calc(50% - ${width / 2}px)`,
        width,
        height,
        transform: `translate(${x}px, ${y}px) rotate(${rot}deg)`,
        zIndex,
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitTapHighlightColor: 'transparent',
        visibility: sent ? 'hidden' : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={() => (pointerClick.current = false)}
    >
      <div ref={bodyRef}>
        <div ref={tiltRef} className={`hand-tilt ${canClick && state === 'none' ? 'hand-tilt-hover' : ''}`}>
          <div
            ref={dealRef}
            {...{ [CARD_ID_ATTR]: card.id }}
            className="card-dealt card-from-pack"
            style={{ width, height, '--deal-delay': `${dealDelayMs}ms` } as React.CSSProperties}
          >
            <PlayingCard
              card={card}
              // The floor card lay face up already
              flipOnEnter={dealDelayMs > 0}
              dimmed={dimmed}
              // Keyboard and screen readers: a finger or a mouse was answered on the press already
              onClick={
                canClick
                  ? () => {
                      if (pointerClick.current) pointerClick.current = false;
                      else onTap();
                    }
                  : undefined
              }
              className={state === 'queued' ? 'card-queued' : ''}
              style={{ width, height, cursor: canClick ? 'pointer' : undefined, ...lampOn(rot) }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
