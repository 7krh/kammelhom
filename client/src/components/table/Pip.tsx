import React from 'react';
import { REFERENCE_STAGES, StageDimensions } from '../../layout/stageAdapter';
import { useLastSeconds } from './CircularTimer';

/** The windows over the table are drawn for the full stage: in Discord's little window they shrink as a whole. */
export const PipFit: React.FC<{ stage: StageDimensions; children: React.ReactNode }> = ({ stage, children }) => {
  const full = REFERENCE_STAGES[stage.mode];
  const fit = Math.min(stage.designWidth / full.width, stage.designHeight / full.height);
  return (
    <div
      className={stage.pip ? 'pip-fit' : 'contents'}
      style={
        stage.pip
          ? { width: stage.designWidth / fit, height: stage.designHeight / fit, transform: `scale(${fit})` }
          : undefined
      }
    >
      {children}
    </div>
  );
};

/** My turn, seen from the corner of the eye: the edge of the little window glows like the embers, and red at the end. */
export const PipEdge: React.FC<{ deadlineAt: number | null }> = ({ deadlineAt }) => (
  <div aria-hidden="true" data-testid="pip-turn" className="pip-edge" data-hurry={useLastSeconds(deadlineAt) || undefined} />
);
