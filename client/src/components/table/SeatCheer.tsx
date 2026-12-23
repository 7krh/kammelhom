import React, { useEffect, useState } from 'react';
import { Callout, Suit } from '@kammelhom/engine';
import { Burst } from '../../animations/Burst';
import { LANDSCAPE_DOCK_SIDE, SEAT_HEIGHT, StageRegion } from '../../layout/stageAdapter';
import { PlayingCard } from '../cards/PlayingCard';
import { TablePosition } from './ThrownCard';

const SHOW_MS = 1700;

/** The middle of a player's picture, in stage px. */
function avatarPoint(region: StageRegion, position: TablePosition): { x: number; y: number } {
  const k = region.seatScale;
  if (position === 'top') return { x: region.playgroundCenterX, y: region.topSeatTop + 175 * k };
  if (position === 'bottom') {
    return {
      x: region.mode === 'landscape' ? LANDSCAPE_DOCK_SIDE / 2 : region.playgroundCenterX,
      y: region.canvasH - region.dockHeight + (region.mode === 'phone' ? 10 : 25),
    };
  }
  return { x: position === 'left' ? region.leftSeatLeft : region.rightSeatLeft, y: region.sideSeatY + (175 - SEAT_HEIGHT / 2) * k };
}

const Cheer: React.FC<{ callout: Callout; position: TablePosition; region: StageRegion; trump: Suit | null }> = ({
  callout,
  position,
  region,
  trump,
}) => {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setOver(true), SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);
  if (over) return null;

  const { x, y } = avatarPoint(region, position);
  const k = region.seatScale;
  const small = callout.kind === 'ekka';
  // Where neither the picture nor the words are
  const cards = position === 'top' ? { x: 150, y: 0 } : { x: 0, y: -150 };
  return (
    <>
      {/* From behind the seat, so the name stays readable */}
      <div className="pointer-events-none absolute z-[29]" style={{ left: x, top: y, scale: k }} data-testid={`cheer-${callout.kind}`}>
        <Burst count={small ? 8 : 12} from={90} to={small ? 185 : 235} size={small ? 30 : 42} />
      </div>
      {callout.kind === 'baloot' && trump && (
        <div dir="ltr" className="pointer-events-none absolute z-[36]" style={{ left: x + cards.x * k, top: y + cards.y * k, scale: k }}>
          {(['K', 'Q'] as const).map((rank, i) => (
            <div key={rank} className="baloot-card absolute" style={{ '--turn': `${i ? 11 : -11}deg`, animationDelay: `${i * 90}ms` } as React.CSSProperties}>
              <PlayingCard card={{ id: `${rank}-${trump}`, rank, suit: trump }} style={{ width: 104, height: 154, borderRadius: 8 }} />
            </div>
          ))}
        </div>
      )}
    </>
  );
};

/** A project, a Baloot or an Ekka is cheered once, at the player who called it. */
export const SeatCheer: React.FC<{ callout?: Callout; position: TablePosition; region: StageRegion; trump: Suit | null }> = (props) =>
  props.callout && ['project', 'baloot', 'ekka'].includes(props.callout.kind) ? (
    <Cheer key={props.callout.id} {...props} callout={props.callout} />
  ) : null;
