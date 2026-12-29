import React, { useEffect, useRef, useState } from 'react';
import { ClientMatchView } from '@kammelhom/engine';
import { TableControlsState } from '../../gameplay/controlsState';
import { HINTS, HintId, endHints, nextHint, rememberHint, seenHints } from '../../gameplay/firstHints';
import { dir, t } from '../../i18n';
import { StageRegion, handTop } from '../../layout/stageAdapter';
import { useSettings } from '../../settings';
import { Leaving } from '../modals/Leaving';

/** Who acts sooner did not need it. */
const WAIT_MS = 1500;

interface FirstHintProps {
  match: ClientMatchView;
  controls: TableControlsState;
  region: StageRegion;
  scale: number;
  /** My card is on its way already. */
  busy: boolean;
}

/** First match of a player who asked to be taught: one line on the rug where their own card will land, gone once they act. */
export const FirstHint: React.FC<FirstHintProps> = ({ match, controls, region, scale, busy }) => {
  const [seen, setSeen] = useState(seenHints);
  const oneTap = useSettings().cardTaps === 1;
  const hint = seen && !busy ? nextHint(match, controls, seen) : null;

  const [shown, setShown] = useState<HintId | null>(null);
  useEffect(() => {
    setShown(null);
    if (!hint) return;
    const timer = setTimeout(() => setShown(hint), WAIT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  const last = useRef<HintId | null>(null);
  useEffect(() => {
    if (last.current && last.current !== hint) {
      rememberHint(last.current);
      setSeen(seenHints());
    }
    last.current = hint;
  }, [hint]);

  const over = match.phase === 'match_over';
  useEffect(() => {
    if (!over) return;
    endHints();
    setSeen(null);
  }, [over]);

  const phone = region.mode === 'phone';
  const low = region.mode === 'landscape';
  // My first won cards lie there
  const pile = !low && match.round?.completedTricks.length ? 10 : 0;
  // Above the hand, which comes up a little on my turn
  // One line on the near edge of the rug, clear of the floor card and the trick. A phone has two, between the seats when held sideways.
  const bottom = phone ? region.playgroundCenterY + region.rugHeight / 2 - 24 : handTop(region) - (low ? 20 : 40) - pile;
  return (
    <div
      dir={dir()}
      role="status"
      className="absolute z-20 -translate-x-1/2 -translate-y-full pointer-events-none"
      style={{
        left: region.playgroundCenterX,
        top: bottom,
        width: 'max-content',
        maxWidth: phone ? 640 : low ? 580 : undefined,
        fontSize: Math.max(24, (low ? 13 : 14.5) / scale),
        lineHeight: low ? 1.15 : 1.45,
      }}
    >
      <Leaving>
        {hint && hint === shown && (
          <p
            key={hint}
            data-hint={hint}
            data-low={handTop(region) - region.handCardH / 2 < bottom || undefined}
            className="say first-hint"
            // The hand lies lower while buying
            style={{ marginBottom: low && controls.bidding.isLiveTurn ? -12 : undefined }}
          >
            {t(hint === 'tap' && oneTap ? 'دورك! اضغط ورقة وتنلعب' : HINTS[hint])
              .split('*')
              .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
          </p>
        )}
      </Leaving>
    </div>
  );
};
