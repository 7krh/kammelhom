import React, { useEffect, useRef, useState } from 'react';
import { StageDimensions, computeStageMetrics, getStageRegion } from './stageAdapter';

/** The rendered room: 34 stage px are 1 cm. It lies with its rug mark (0, 0) under the middle of the rug. */
const ROOMS = { phone: { w: 1360, h: 2312, down: 136 }, wide: { w: 2550, h: 1428, down: 102 } };

interface ReferenceStageProps {
  children: (stage: StageDimensions) => React.ReactNode;
  backdropClassName?: string;
  /** Unscaled height of the top bar; its surface runs across the whole window, past the stage. */
  topbarHeight: (stage: StageDimensions) => number;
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
          backgroundPosition: `center calc(${stage.containerHeight / 2}px + ${rugY + (room.down - room.h / 2) * roomScale}px)`,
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
