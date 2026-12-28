import React, { useLayoutEffect, useRef, useState } from 'react';
import { Card } from '@kammelhom/engine';
import { FLOOR_STRIPS, Vec, floorFrames, isStill } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { DEFAULT_CARD_BACK } from '../cards/cardAssets';
import { PlayingCard } from '../cards/PlayingCard';
import { PlayingCardFace } from '../cards/PlayingCardFace';

const STRIPS = Array.from({ length: FLOOR_STRIPS }, (_, i) => i);
/** The strips lie a little over each other, so no line shows between them. */
const OVERLAP = 0.6;
/** Room for the card's black line, which lies outside the paper. */
const EDGE = 2;

interface FloorCardProps {
  card: Card;
  /** The dealer's pack, from the middle of the rug, and how it is turned. */
  from: Vec & { angle: number };
  width: number;
  height: number;
}

/**
 * The card the players bid on. It slides off the dealer's pack with its back up, bends as it is turned over, and hits
 * the rug with its sound. In the air it is made of strips; the real card takes their place at the hit.
 */
export const FloorCard: React.FC<FloorCardProps> = ({ card, from, width, height }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [air, setAir] = useState<'none' | 'paper' | 'flat'>(() => (isStill() ? 'none' : isCalm() ? 'flat' : 'paper'));
  // It turns the way it travels
  const [upright] = useState(() => Math.abs(from.y) > Math.abs(from.x));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || air === 'none') return;
    const frames = floorFrames(from, upright ? height : width, upright, air === 'flat');
    const play = (part: string, keyframes: Keyframe[]) => el.querySelector(`[data-floor="${part}"]`)?.animate(keyframes, frames.ms);
    const moves = [play('card', frames.card), play('shadow', frames.shadow), play('air', frames.air), play('rest', frames.rest)];
    for (const i of STRIPS) {
      moves.push(play(`strip-${i}`, frames.strips[i]), play(`shade-${i}-from`, frames.shades[i]), play(`shade-${i}-to`, frames.shades[i + 1]));
    }
    if (moves[0]) moves[0].onfinish = () => setAir('none');
    return () => moves.forEach((move) => move?.cancel());
    // Turned over once
  }, []);

  const size = (upright ? height : width) / FLOOR_STRIPS;
  /** The window onto the whole card that strip `i` shows, and the card inside it. */
  const cut = (i: number) => {
    const start = i === 0 ? -EDGE : i * size - OVERLAP;
    const end = i === FLOOR_STRIPS - 1 ? FLOOR_STRIPS * size + EDGE : (i + 1) * size + OVERLAP;
    const box = upright ? { left: -EDGE, top: start, width: width + 2 * EDGE, height: end - start } : { left: start, top: -EDGE, width: end - start, height: height + 2 * EDGE };
    return { box, whole: { left: -box.left, top: -box.top, width, height } };
  };

  return (
    <div ref={ref} data-testid="floor-card" className="absolute" style={{ width, height }}>
      <div data-floor="shadow" className="thrown-shadow absolute inset-0" />
      <div data-floor="card" className="absolute inset-0">
        <div data-floor="rest">
          <PlayingCard card={card} style={{ width, height }} />
        </div>
        {air === 'flat' && <img data-floor="air" src={DEFAULT_CARD_BACK} alt="" className="floor-back absolute inset-0 h-full w-full opacity-0" />}
        {air === 'paper' && (
          <div data-floor="air" aria-hidden className="floor-air absolute inset-0 opacity-0 pointer-events-none" dir="ltr">
            {STRIPS.map((i) => {
              const front = cut(i);
              // Turned over, the back's strips run the other way
              const back = cut(FLOOR_STRIPS - 1 - i);
              return (
                <div
                  key={i}
                  data-floor={`strip-${i}`}
                  className="floor-strip absolute inset-0"
                  style={{ transformOrigin: upright ? `50% ${(i + 0.5) * size}px` : `${(i + 0.5) * size}px 50%` }}
                >
                  <div className="floor-side" style={front.box}>
                    <div className="floor-front absolute" style={front.whole}>
                      <PlayingCardFace card={card} />
                    </div>
                    {[upright ? '0deg' : '-90deg', upright ? '180deg' : '90deg'].map((way, end) => (
                      <div
                        key={way}
                        data-floor={`shade-${i}-${end ? 'to' : 'from'}`}
                        className="absolute inset-0 opacity-0"
                        style={{ background: `linear-gradient(${way}, transparent, #4a2c0c)` }}
                      />
                    ))}
                  </div>
                  {/* Turned round the middle of the card, so it covers its front exactly */}
                  <div className="absolute inset-0 floor-turned" style={{ transform: upright ? 'rotateX(180deg)' : 'rotateY(180deg)' }}>
                    <div className="floor-side" style={back.box}>
                      <img src={DEFAULT_CARD_BACK} alt="" draggable={false} className="floor-back absolute max-w-none" style={back.whole} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
