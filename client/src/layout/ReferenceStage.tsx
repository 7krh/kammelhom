import React, { useLayoutEffect, useRef, useState } from 'react';
import { CampLife } from './RoomLife';
import { useCalm } from '../animations/useMotion';
import { useLastSeconds } from '../components/table/CircularTimer';
import { usePip } from '../discord/pip';
import { useSettings } from '../settings';
import { LANDSCAPE_DOCK_SIDE, StageDimensions, computeStageMetrics, getStageRegion, handTop } from './stageAdapter';

/** The rendered sand with the seats, the fire and the coffee on it: 34 stage px are 7 real cm. Its rug mark (0, 0) lies under the middle of the rug. */
const ROOMS = { phone: { w: 1360, h: 2312, down: 136 }, wide: { w: 2550, h: 1428, down: 102 } };
/** The sun's light is one small square picture with the middle of the rug in its middle. */
const SUN_W = 3000;

interface ReferenceStageProps {
  children: (stage: StageDimensions) => React.ReactNode;
  backdropClassName?: string;
  /** Unscaled height of the top bar; its surface runs across the whole window, past the stage. */
  topbarHeight: (stage: StageDimensions) => number;
  /** The fire wakes again when this changes. */
  fire?: React.Key;
  /** It is my turn: the sun lights my place. */
  myTurn?: boolean;
  /** When my turn ends. */
  turnEndsAt?: number | null;
}

/** The dock's leather goes on to the edges of the screen, past what the phone keeps for itself. */
const DockPast: React.FC<{ mode: string; turn: boolean; endsAt: number | null; style: React.CSSProperties }> = ({ mode, turn, endsAt, style }) => (
  <div className="dock-past pointer-events-none absolute" data-room={mode} data-turn={turn || undefined} data-hurry={useLastSeconds(endsAt) || undefined} style={style}>
    <i />
    <i />
  </div>
);

/**
 * Renders the game into a fixed-size design canvas
 * (1080x1920 Phone Portrait or 2560x1920 Tablet/Desktop Landscape),
 * observed via ResizeObserver and uniformly scaled with
 * `scale = Math.min(availableWidth / designWidth, availableHeight / designHeight)`.
 * Respects mobile safe-area insets and fills letterbox margins cleanly without stretching.
 */
export const ReferenceStage: React.FC<ReferenceStageProps> = ({
  children,
  backdropClassName = 'bg-[#36383a]',
  topbarHeight,
  fire,
  myTurn = false,
  turnEndsAt = null,
}) => {
  const calm = useCalm();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pip = usePip();
  const [stage, setStage] = useState<StageDimensions>(() =>
    computeStageMetrics(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 800,
      pip
    )
  );
  /** What the notch and the phone's own bars take on each side. */
  const { look } = useSettings();
  const [bars, setBars] = useState({ top: 0, left: 0, right: 0 });

  // Before it is painted: a replay puts up a new table with every jump, and its panel leaves less room than the window
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      // Without the padding: the phone's own bars take that part of the window
      const pad = getComputedStyle(el);
      const [top, left, right] = [pad.paddingTop, pad.paddingLeft, pad.paddingRight].map(parseFloat);
      const width = el.clientWidth - left - right;
      const height = el.clientHeight - top - parseFloat(pad.paddingBottom);
      if (width <= 0 || height <= 0) return;
      setStage(computeStageMetrics(width, height, pip));
      setBars({ top, left, right });
    };

    update();
    const observer = new ResizeObserver(() => update());
    observer.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, [pip]);

  const scaledWidth = stage.designWidth * stage.scale;
  const scaledHeight = stage.designHeight * stage.scale;
  const kind = stage.mode === 'phone' ? 'phone' : 'wide';
  const room = ROOMS[kind];
  // Never smaller than the window
  const roomScale = Math.max(stage.scale, (stage.containerWidth + bars.left + bars.right) / room.w);
  const region = getStageRegion(stage);
  const stageTop = bars.top + (stage.containerHeight - scaledHeight) / 2;
  const middle = bars.left + stage.containerWidth / 2;
  const rugMiddle = stageTop + region.playgroundCenterY * stage.scale;
  const roomTop = rugMiddle + (room.down - room.h / 2) * roomScale;

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className={`fixed inset-0 w-screen h-dvh flex items-center justify-center ${backdropClassName}`}
      style={{
        overflow: 'clip',
        paddingTop: 'var(--safe-t)',
        paddingBottom: 'var(--safe-dock)',
        paddingLeft: 'var(--safe-l)',
        paddingRight: 'var(--safe-r)',
      }}
    >
      <div
        className="room pointer-events-none absolute inset-0"
        data-room={kind}
        data-turn={myTurn || undefined}
        data-calm={calm || undefined}
        style={{
          backgroundSize: `${room.w * roomScale}px ${room.h * roomScale}px`,
          backgroundPosition: `${middle - (room.w / 2) * roomScale}px ${roomTop}px`,
          '--sun-at': `${middle - (SUN_W / 2) * roomScale}px ${rugMiddle - (SUN_W / 2) * roomScale}px / ${SUN_W * roomScale}px auto`,
        } as React.CSSProperties}
      >
        <div className="sun-light absolute inset-0" />
        {/* My turn: the sun on the sand behind my cards */}
        <div className="turn-sun absolute" style={{ left: middle, top: stageTop + handTop(region) * stage.scale, width: region.handWidth + 340, scale: stage.scale }} />
      </div>
      {/* Over the light, so the light itself stays one still picture */}
      <div className="pointer-events-none absolute" style={{ left: middle, top: rugMiddle, scale: roomScale, transformOrigin: '0 0' }}>
        {look === 'camp' && <CampLife key={`${kind} ${fire}`} room={kind} />}
      </div>

      <div
        className="topbar-surface pointer-events-none absolute inset-x-0 top-0"
        style={{ height: stageTop + topbarHeight(stage) * stage.scale, '--above': `${stageTop}px` } as React.CSSProperties}
      />

      <DockPast
        mode={stage.mode}
        turn={myTurn}
        endsAt={turnEndsAt}
        style={{
          left: middle - scaledWidth / 2,
          top: stageTop + scaledHeight,
          transform: `scale(${stage.scale})`,
          transformOrigin: '0 0',
          '--dock': `${region.dockHeight}px`,
          '--dock-x': `${region.bottomPanelLeft}px`,
          '--dock-w': `${stage.mode === 'landscape' ? LANDSCAPE_DOCK_SIDE : region.bottomPanelWidth}px`,
          '--stage-w': `${region.canvasW}px`,
        } as React.CSSProperties}
      />

      {/* Exact scaled-pixel bounding wrapper prevents browser focus-scroll shifting of the unscaled stage */}
      <div
        className="relative shrink-0"
        style={{
          width: `${scaledWidth}px`,
          height: `${scaledHeight}px`,
          overflowX: 'visible', overflowY: 'clip',
        }}
      >
        {/* Fixed-design-size stage uniformly scaled from top-left inside its exact visual footprint */}
        <div
          className="absolute top-0 left-0"
          style={{
            width: `${stage.designWidth}px`,
            height: `${stage.designHeight}px`,
            transform: `scale(${stage.scale})`,
            ['--px' as string]: 1 / stage.scale, // one real pixel
            transformOrigin: 'top left',
            overflowX: 'visible', overflowY: 'clip',
          }}
        >
          {children(stage)}
        </div>
      </div>
    </div>
  );
};
