import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from '../Icons';
import { RANK_LINES, type PointPart, type RankedResult } from '@kammelhom/engine';
import { CountUp } from '../../animations/CountUp';
import { useCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { count, rankName } from '../../online/text';
import { t } from '../../i18n';
import { RankBadge, loadRankBadge } from './RankBadge';
import { RANK_TURN, RankTurn, cutBadge, type RankWay } from './RankTurn';
import '../../styles/motion.css';

/** The new rank comes after the reasons, and at the table once the win or loss sound has ended. */
const REVEAL_MS = { table: 2600, dialog: 1100 };
const REASON_GAP_MS = 110;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

function reason({ kind, points }: PointPart, { outcome, quality }: RankedResult): string {
  const won = outcome === 'win';
  const up = points > 0;
  switch (kind) {
    case 'result':
      return t(won ? 'فوز' : 'خسارة');
    case 'rivals':
      return t(up ? 'الخصوم أقوى منكم' : 'الخصوم أضعف منكم');
    case 'score':
      return t(won ? (up ? 'فوز كبير' : 'فوز بفارق بسيط') : up ? 'خسارة بفارق بسيط' : 'خسارة كبيرة');
    case 'quality':
      return t('جودة لعبك {0}%', quality ?? 0);
    case 'streak':
      return t(up ? 'سلسلة انتصارات' : 'سلسلة خسائر');
    case 'level':
      return t(up ? 'مستواك أعلى من رتبتك' : 'رتبتك أعلى من مستواك');
    case 'start':
      return t('أول صكاتك في الموسم');
    case 'guard':
      return t('حماية رتبتك');
    case 'left':
      return t('طلعت من الصكة');
  }
}

/** What a ranked match did to my points, and why. Drawn on a dark panel, or larger on the table's paper. */
export const RankedOutcome: React.FC<{ result: RankedResult; large?: boolean; skipped?: boolean }> = ({
  result,
  large = false,
  skipped = false,
}) => {
  const { outcome, pointsBefore, pointsAfter, rankBefore, rankAfter, placementsLeft, parts = [] } = result;
  const change = pointsAfter - pointsBefore;
  const place = (rank: string | null) => RANK_LINES.findIndex((l) => l.rank === rank);
  const moved = rankAfter !== rankBefore;
  const up = moved && place(rankAfter) > place(rankBefore);
  const isPlacement = rankBefore === null;
  const way: RankWay = isPlacement ? 'first' : up ? 'up' : 'down';

  const calm = useCalm();
  const [tapped, setTapped] = useState(false);
  const hurry = skipped || tapped;
  const [revealed, setRevealed] = useState(!moved);
  useEffect(() => {
    loadRankBadge(rankAfter);
    if (moved && !calm) void cutBadge(rankAfter).then(() => cutBadge(rankBefore));
  }, [rankAfter]);
  /** How far into its way the badge started: a tap leaves out what comes before the sound. */
  const [turn, setTurn] = useState<number | null>(null);
  const [landed, setLanded] = useState(!moved);
  useEffect(() => {
    if (revealed) return;
    const show = () => {
      setRevealed(true);
      if (isPlacement) soundEngine.playReveal();
      else soundEngine.playRankChange(up);
    };
    const { lead } = RANK_TURN[way];
    const at = hurry ? 0 : REVEAL_MS[large ? 'table' : 'dialog'];
    const ids = [window.setTimeout(() => setTurn(hurry ? lead : 0), at && at - lead), window.setTimeout(show, at)];
    return () => ids.forEach(clearTimeout);
  }, [revealed, hurry]);
  useEffect(() => {
    if (!revealed || landed) return;
    const id = window.setTimeout(() => setLanded(true), RANK_TURN[way].hit);
    return () => window.clearTimeout(id);
  }, [revealed]);
  /** The first rank of the season gets the whole width. */
  const isFirstRank = isPlacement && moved;
  const rankShown = landed ? rankAfter : rankBefore;
  const size = large ? (isFirstRank ? 'w-60 h-60 land:w-40 land:h-40' : 'w-32 h-32') : 'w-24 h-24 short:w-16 short:h-16';

  const gain = large ? 'text-[#8a5a08]' : 'text-[#f0c662]';
  const note = large ? 'text-[26px]' : 'text-sm';
  const playedWell = outcome === 'loss' && parts.some((p) => p.kind === 'quality' && p.points >= 2);
  return (
    <div
      data-testid="ranked-outcome"
      data-calm={calm || undefined}
      data-skip={hurry || undefined}
      onPointerDown={() => setTapped(true)}
      className={`relative isolate w-full flex items-center justify-center font-bold ${large ? (isFirstRank ? 'flex-col-reverse gap-2 land:flex-row land:gap-8' : 'gap-8') : 'flex-col short:flex-row gap-3 short:gap-6'}`}
    >
      <div data-keep className="shrink-0 flex flex-col items-center leading-tight">
        {turn !== null && !calm ? (
          <RankTurn key={turn} from={rankBefore} to={rankAfter} way={way} place={place(rankAfter)} large={large} late={turn} className={size} />
        ) : (
          <div key={String(rankShown)} className={moved && landed ? 'rank-calm' : ''}>
            <RankBadge rank={rankShown} className={size} />
          </div>
        )}
        {!isPlacement && (
          <bdi dir="ltr" className={`${large ? 'text-[60px]' : 'text-4xl'} ${change > 0 ? gain : ''}`}>
            <CountUp from={0} to={change} delayMs={250} done={hurry} format={signed} />
          </bdi>
        )}
        {(rankShown || moved) && (
          <div className={`inline-grid justify-items-center ${large ? (isFirstRank ? 'text-[60px] land:text-[44px]' : 'text-[32px]') : 'text-lg'}`}>
            {/* Both names keep their place, so nothing moves aside when the badge lands */}
            {(moved ? [false, true] : [true]).map((after) => (
              <div
                key={String(after)}
                className={`[grid-area:1/1] flex items-center gap-1.5 ${after === landed ? (moved && after ? 'rank-name' : '') : !landed && !after ? (revealed && !calm ? 'rank-name-old' : '') : 'invisible'}`}
                style={after ? undefined : { animationDelay: `${RANK_TURN[way].hit - 150}ms` }}
                data-way={way}
                data-testid={moved && after && landed ? 'ranked-moved' : undefined}
              >
                {(after ? rankAfter : rankBefore) ? rankName(after ? pointsAfter : pointsBefore) : '\u00a0'}
                {moved && after && !isPlacement && (up ? <ArrowUp className="rank-arrow-up w-[1em] h-[1em]" /> : <ArrowDown className="rank-arrow-down w-[1em] h-[1em]" />)}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 w-full min-w-0">
        {parts.length > 0 && (
          <ul className={large ? 'text-[30px] leading-[46px]' : 'text-base leading-9 short:text-sm short:leading-6'}>
            {parts.map((p, i) => (
              <li
                key={p.kind}
                style={{ animationDelay: `${150 + i * REASON_GAP_MS}ms` }}
                className={`score-row flex items-center justify-between gap-3 border-b-2 last:border-0 ${large ? 'border-[#cdb68a]' : 'border-[var(--line)]'}`}
              >
                <span className="truncate">{reason(p, result)}</span>
                <bdi dir="ltr" className={`tabular-nums ${p.points > 0 ? gain : ''}`}>
                  {signed(p.points)}
                </bdi>
              </li>
            ))}
          </ul>
        )}
        {isPlacement && outcome !== 'void' && (
          <div className={`text-center leading-relaxed ${large ? 'text-[34px]' : 'text-lg'}`}>
            <div>{rankAfter ? t(landed ? 'طلعت رتبتك!' : 'ورتبتك هي...') : t('باقي {0} وتطلع رتبتك', count(placementsLeft, 'match'))}</div>
            {result.quality !== undefined && <div className={gain}>{t('جودة لعبك {0}%', result.quality)}</div>}
          </div>
        )}
        {playedWell && <div className={note}>{t('لعبك ممتاز، بس الورق ما خدمك')}</div>}
        {outcome === 'void' && (
          <div className={`text-center ${note}`}>
            {result.partnerLeft ? t('خويك طلع، فما نقصت نقاطك') : t('الصكة ملغاة، ونقاطك ما تغيّرت')}
          </div>
        )}
      </div>
    </div>
  );
};
