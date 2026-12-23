import React, { useEffect, useRef } from 'react';

/** One press of an arrow key. A finger lands on the same steps. */
const STEP = 5;
/** Below this a finger may still be about to scroll the page. */
const SLIDE_PX = 6;
/** After the last arrow key. */
const KEYS_REST_MS = 500;

interface VolumeSliderProps {
  label: string;
  value: number;
  testId: string;
  /** At every step while it moves. */
  onSlide: (value: number) => void;
  /** Once, when it is let go. */
  onDone: (value: number, before: number) => void;
}

/** The pointer is followed here, because on an iPhone a real slider only answers on its knob. Keys and screen readers use the real one. */
export const VolumeSlider: React.FC<VolumeSliderProps> = ({ label, value, testId, onSlide, onDone }) => {
  const drag = useRef<{ x: number; before: number; value: number; moving: boolean } | null>(null);
  const keys = useRef<{ before: number; value: number; timer: number } | null>(null);

  const finishKeys = () => {
    if (!keys.current) return;
    window.clearTimeout(keys.current.timer);
    const { value: last, before } = keys.current;
    keys.current = null;
    onDone(last, before);
  };
  const latest = useRef(finishKeys);
  latest.current = finishKeys;
  useEffect(() => () => latest.current(), []);

  const slideTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const knob = parseFloat(getComputedStyle(e.currentTarget).getPropertyValue('--knob'));
    const fromLeft = (e.clientX - box.left - knob / 2) / (box.width - knob);
    const along = getComputedStyle(e.currentTarget).direction === 'rtl' ? 1 - fromLeft : fromLeft;
    const next = Math.round((Math.min(1, Math.max(0, along)) * 100) / STEP) * STEP;
    if (next === drag.current!.value) return;
    drag.current!.value = next;
    onSlide(next);
  };

  return (
    <div
      className="volume"
      data-testid={testId}
      data-level={value}
      style={{ '--level': value } as React.CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0 || drag.current) return;
        finishKeys();
        drag.current = { x: e.clientX, before: value, value, moving: e.pointerType !== 'touch' };
        e.currentTarget.setPointerCapture(e.pointerId);
        if (drag.current.moving) slideTo(e);
      }}
      onPointerMove={(e) => {
        const now = drag.current;
        if (!now) return;
        now.moving ||= Math.abs(e.clientX - now.x) > SLIDE_PX;
        if (now.moving) slideTo(e);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        slideTo(e);
        const { value: last, before } = drag.current;
        drag.current = null;
        onDone(last, before);
      }}
      onPointerCancel={() => {
        // It was a scroll after all
        if (drag.current && drag.current.value !== drag.current.before) onSlide(drag.current.before);
        drag.current = null;
      }}
    >
      <input
        type="range"
        data-quiet
        min={0}
        max={100}
        step={STEP}
        value={value}
        aria-label={label}
        aria-valuetext={`${value}%`}
        onChange={(e) => {
          const next = Number(e.target.value);
          window.clearTimeout(keys.current?.timer);
          keys.current = { before: keys.current?.before ?? value, value: next, timer: window.setTimeout(() => latest.current(), KEYS_REST_MS) };
          onSlide(next);
        }}
      />
      <div className="volume-groove">
        <div className="volume-fill" />
      </div>
      <div className="volume-knob" aria-hidden="true">
        <svg viewBox="0 0 40 40" strokeLinejoin="round">
          <path d="M20 6 36 22 20 38 4 22z" fill="#140d08" stroke="#140d08" strokeWidth="4" />
          <path d="M20 4 36 20 20 36 4 20z" fill="#f8ebcf" stroke="#140d08" strokeWidth="2.5" />
          <path d="M20 13 27 20 20 27 13 20z" fill="#2a211a" />
        </svg>
      </div>
    </div>
  );
};
