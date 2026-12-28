import React, { useLayoutEffect, useRef } from 'react';
import { Card, Suit } from '@kammelhom/engine';
import {
  CARD_ID_ATTR,
  dealFrom,
  isStill,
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
/** A card chosen early waits a little lower than one that is only looked at. */
const WAIT = 0.32;
/** It can be interrupted anywhere. */
const MOVE = 'transform 220ms var(--ease-out)';
/** A finger that slid along the hand takes the card with it once it is this far up (design px). */
const SLIDE_UP = 50;

/** A blocked card was tapped: it cannot get up, and the cards that may be played show themselves. */
function showPlayable(blocked: HTMLElement) {
  if (isCalm()) return;
  const hop = (slot: Element, up: number, delay: number) => {
    const tilt = slot.querySelector('.hand-tilt');
    if (!tilt || tilt.getAnimations().some((a) => a.id === 'hop')) return;
    tilt.animate(
      [
        { translate: '0 0', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        { translate: `0 ${-up}px`, offset: 0.4, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
        { translate: '0 0' },
      ],
      { duration: 300, delay, id: 'hop' }
    );
  };
  hop(blocked, 10, 0);
  const free = blocked.parentElement?.querySelectorAll('[data-hand-slot]:not([data-blocked])') ?? [];
  free.forEach((slot, i) => hop(slot, 40, 60 + i * Math.min(40, 240 / free.length)));
}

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
  /** Once it is known, trump cards step out of the fan and go to its front. */
  trumpSuit: Suit | null;
  onTap: () => void;
  /** One tap plays it: the press only raises it, and letting go is the tap. */
  tapPlays: boolean;
  /** Dragged up and let go. True if the card went to the table. */
  onThrow: () => boolean;
  /** A finger slides along the hand: raises the card under it and returns that card's id. */
  onSlide: (clientX: number) => string;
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
  trumpSuit,
  onTap,
  tapPlays,
  onThrow,
  onSlide,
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
    slide: boolean;
    /** Where the finger and the card were when the drag began. */
    drag: { x: number; y: number; cardX: number; cardY: number } | null;
  } | null>(null);
  const pointerClick = useRef(false);
  const deal = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const el = dealRef.current;
    if (!el) return;
    // The floor card a buyer takes lay in the middle; every other card comes from the dealer's pack
    const callOff = measureThenMove(() => () => {
      deal.current = dealFrom(el, dealDelayMs ? 'pack' : 'floor', rot, 0, dealDelayMs, isCalm());
    });
    return () => {
      callOff();
      deal.current?.cancel();
    };
    // The deal flight runs once, when the card first enters the hand.
  }, []);

  const place = `translate(${x}px, ${y}px) rotate(${rot}deg)`;
  const last = useRef({ place, trumpSuit });
  useLayoutEffect(() => {
    const el = slotRef.current;
    const { place: from, trumpSuit: before } = last.current;
    last.current = { place, trumpSuit };
    if (!el || !trumpSuit || before === trumpSuit || isStill()) return;
    // The hand is sorted again: React moves the elements, and a moved element forgets its transition
    const isTrump = card.suit === trumpSuit;
    el.animate([{ transform: from }, { transform: place }], {
      duration: 330,
      delay: isTrump ? 70 : 0,
      easing: 'cubic-bezier(0.45, 0, 0.25, 1)',
      fill: 'backwards',
    });
    if (!isTrump || el.closest('[data-calm]')) return;
    // Out of the fan first, then along behind the others
    const up = `0px ${-height * 0.38}px`;
    el.animate(
      [
        { translate: '0px 0px', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        { translate: up, offset: 0.3 },
        { translate: up, offset: 0.6, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' },
        { translate: '0px 0px' },
      ],
      480
    );
  }, [place, trumpSuit]);

  /** Back to its place in the fan, from wherever it is now. */
  const rest = () => {
    if (!bodyRef.current || !tiltRef.current) return;
    bodyRef.current.style.transition = MOVE;
    bodyRef.current.style.transform = `translate(0px, ${-height * (state === 'raised' ? LIFT : state === 'queued' ? WAIT : 0)}px)`;
    tiltRef.current.style.transform = '';
  };

  // Also brings back a card the server refused.
  useLayoutEffect(() => {
    if (!sent && !press.current?.drag) rest();
  }, [state, sent]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (dimmed && e.button === 0) showPlayable(e.currentTarget as HTMLElement);
    // Not while it is still being dealt
    if (!canClick || e.button !== 0 || press.current || deal.current?.playState === 'running') return;
    pointerClick.current = true;
    press.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      scale: stageScaleOf(e.currentTarget),
      done: state === 'none' && !tapPlays,
      slide: false,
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
      const right = Math.abs(e.clientX - p.x);
      const up = p.y - e.clientY;
      if (!p.slide) {
        if (Math.hypot(right, up) < DRAG_START_PX) return;
        // A mouse points at one card; a finger covers two of them, so it may look for its card first
        p.slide = e.pointerType !== 'mouse' && right > 2 * Math.abs(up);
      }
      if (p.slide && up / p.scale < SLIDE_UP) {
        p.done = true;
        const slot = document.querySelector(`[${CARD_ID_ATTR}="${onSlide(e.clientX)}"]`)?.closest('[data-hand-slot]');
        if (slot && slot !== slotRef.current) {
          press.current = null;
          rest();
          slot.setPointerCapture(e.pointerId);
        }
        return;
      }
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

  /** The finger slid here from another card. */
  const onGotPointerCapture = (e: React.PointerEvent) => {
    if (press.current || !canClick) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scale: stageScaleOf(e.currentTarget), done: true, slide: true, drag: null };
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
      data-blocked={dimmed || undefined}
      className="absolute bottom-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        left: `calc(50% - ${width / 2}px)`,
        width,
        height,
        transform: place,
        zIndex,
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitTapHighlightColor: 'transparent',
        visibility: sent ? 'hidden' : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onGotPointerCapture={onGotPointerCapture}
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
