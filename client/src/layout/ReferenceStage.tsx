import React, { useEffect, useRef, useState } from 'react';
import { Steam } from './RoomLife';
import { StageDimensions, computeStageMetrics, getStageRegion } from './stageAdapter';

/** The rendered room: 34 stage px are 1 cm. It lies with its rug mark (0, 0) under the middle of the rug. */
const ROOMS = { phone: { w: 1360, h: 2312, down: 136 }, wide: { w: 2550, h: 1428, down: 102 } };
/** On wide windows everything beside the rug stands in this part of its pictures' height. */
const THINGS = { from: 0.14, to: 0.88 };
/** The lamp's light is one small square picture with the middle of the rug in its middle. */
const LAMP_W = 3000;

interface ReferenceStageProps {
  children: (stage: StageDimensions) => React.ReactNode;
  backdropClassName?: string;
  /** Unscaled height of the top bar; its surface runs across the whole window, past the stage. */
  topbarHeight: (stage: StageDimensions) => number;
  /** The coffee is poured again when this changes. */
  coffee?: React.Key;
}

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
  coffee,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stage, setStage] = useState<StageDimensions>(() =>
    computeStageMetrics(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 800
    )
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      // Without the padding: the phone's own bars take that part of the window
      const pad = getComputedStyle(el);
      const width = el.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
      const height = el.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
      if (width > 0 && height > 0) setStage(computeStageMetrics(width, height));
    };

    update();
    const observer = new ResizeObserver(() => update());
    observer.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  const scaledWidth = stage.designWidth * stage.scale;
  const scaledHeight = stage.designHeight * stage.scale;
  const kind = stage.mode === 'phone' ? 'phone' : 'wide';
  const room = ROOMS[kind];
  // Never smaller than the window
  const roomScale = Math.max(stage.scale, stage.containerWidth / room.w);
  const rugY = getStageRegion(stage).playgroundCenterY * stage.scale - scaledHeight / 2;
  const rugMiddle = stage.containerHeight / 2 + rugY;
  const roomTop = rugMiddle + (room.down - room.h / 2) * roomScale;
  // The things: smaller where the window is too low for them, so the bar and the lower edge cut nothing
  const barBottom = (stage.containerHeight - scaledHeight) / 2 + topbarHeight(stage) * stage.scale;
  const thingScale = kind === 'phone' ? roomScale : Math.min(roomScale, (stage.containerHeight - barBottom) / ((THINGS.to - THINGS.from) * room.h));
  const thingsH = room.h * thingScale;
  const thingsTop = kind === 'phone' ? roomTop : Math.max(barBottom - THINGS.from * thingsH, Math.min(roomTop, stage.containerHeight - THINGS.to * thingsH));
  const thingsSide = ((stage.containerWidth - room.w * roomScale) / 2) * (thingScale / roomScale);

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className={`fixed inset-0 w-screen h-screen flex items-center justify-center ${backdropClassName}`}
      style={{
        overflow: 'clip',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <div
        className="room pointer-events-none absolute inset-0"
        data-room={kind}
        style={{
          backgroundSize: `${room.w * roomScale}px ${room.h * roomScale}px`,
          backgroundPosition: `center ${roomTop}px`,
        }}
      >
        <div
          className="room-things absolute"
          style={{ top: thingsTop, height: thingsH, left: thingsSide, right: thingsSide }}
        >
          <Steam key={`${kind} ${coffee}`} room={kind} />
        </div>
      </div>
      <div
        className="lamp-light pointer-events-none absolute inset-0"
        style={{
          backgroundSize: `${LAMP_W * roomScale}px auto`,
          backgroundPosition: `center ${rugMiddle - (LAMP_W / 2) * roomScale}px`,
        }}
      />

      <div
        className="topbar-surface pointer-events-none absolute inset-x-0"
        style={{
          top: `calc((100% - ${scaledHeight}px + env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) / 2)`,
          height: topbarHeight(stage) * stage.scale,
        }}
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
