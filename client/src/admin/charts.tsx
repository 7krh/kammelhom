import React, { useRef } from 'react';
import type { DayNumbers } from '@kammelhom/engine';
import { day } from '../online/text';
import { dir, t } from '../i18n';
import { Card } from './ui';

export interface Series { name: string; color: string; of: (d: DayNumbers) => number }

export const dayName = (d: DayNumbers) => day(Date.parse(`${d.day}T12:00:00+03:00`));

const W = 300;
const H = 100;

/** The next round number above, so the scale is easy to read. */
function roundUp(n: number): number {
  if (n <= 10) return n <= 5 ? 5 : 10;
  const step = 10 ** Math.floor(Math.log10(n));
  return [1, 1.5, 2, 3, 4, 6, 8, 10].map((k) => k * step).find((v) => v >= n)!;
}

/** Days from left to right. The names above it carry the numbers of the picked day. */
export const DayChart: React.FC<{
  title: string;
  kind: 'lines' | 'bars';
  days: DayNumbers[];
  series: Series[];
  picked: number;
  onPick: (index: number) => void;
}> = ({ title, kind, days, series, picked, onPick }) => {
  const plot = useRef<HTMLDivElement>(null);
  const n = days.length;
  const width = W / n;
  const middle = (i: number) => (i + 0.5) * width;
  const top = roundUp(
    Math.max(0, ...days.map((d) => (kind === 'bars' ? series.reduce((sum, s) => sum + s.of(d), 0) : Math.max(...series.map((s) => s.of(d))))))
  );
  const y = (v: number) => H - (v / top) * H;
  const at = (x: number) => {
    const box = plot.current!.getBoundingClientRect();
    return Math.min(n - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * n)));
  };
  const today = days[picked];

  return (
    <Card title={title} action={<span className="text-sm font-bold text-[#d9c7a4]">{dayName(today)}</span>}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={kind === 'lines' ? 'w-3.5 h-1 rounded-full' : 'w-3 h-3 rounded-sm'} style={{ background: s.color }} />
            <b className="tabular-nums">{s.of(today)}</b>
            <span className="text-[#d9c7a4]">{s.name}</span>
          </li>
        ))}
      </ul>
      <div dir="ltr">
        <div className="text-xs font-semibold text-[#d9c7a4] tabular-nums mb-1">{top}</div>
        <div
          ref={plot}
          role="slider"
          tabIndex={0}
          aria-label={t('{0}: اختر اليوم', title)}
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={picked + 1}
          aria-valuetext={`${dayName(today)}: ${series.map((s) => `${s.name} ${s.of(today)}`).join(', ')}`}
          className="adm-plot"
          onClick={(e) => onPick(at(e.clientX))}
          onPointerMove={(e) => e.pointerType === 'mouse' && onPick(at(e.clientX))}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -n, End: n }[e.key];
            if (!step) return;
            e.preventDefault();
            onPick(Math.min(n - 1, Math.max(0, picked + step)));
          }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {[0, H / 2, H].map((line) => (
              <path key={line} d={`M0 ${line}H${W}`} stroke="var(--night-400)" vectorEffect="non-scaling-stroke" />
            ))}
            <rect x={picked * width} width={width} height={H} fill="#f8ebcf" opacity="0.14" />
            {kind === 'lines'
              ? series.map((s) => (
                  <polyline
                    key={s.name}
                    points={days.map((d, i) => `${middle(i)},${y(s.of(d))}`).join(' ')}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ))
              : days.map((d, i) => {
                  let below = 0;
                  return series.map((s) => {
                    const value = s.of(d);
                    if (value === 0) return null;
                    below += value;
                    return (
                      <rect
                        key={`${i}-${s.name}`}
                        x={middle(i) - width * 0.4}
                        width={width * 0.8}
                        y={y(below)}
                        height={(value / top) * H}
                        fill={s.color}
                        stroke="var(--night-700)"
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  });
                })}
          </svg>
          {kind === 'lines' &&
            series.map((s) => (
              <span
                key={s.name}
                aria-hidden="true"
                className="absolute w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--night-700)] pointer-events-none"
                style={{ background: s.color, left: `${(middle(picked) / W) * 100}%`, top: `${y(s.of(today))}%` }}
              />
            ))}
        </div>
        <div className="flex justify-between mt-1.5 text-xs font-semibold text-[#d9c7a4]">
          <span dir={dir()}>{dayName(days[0])}</span>
          <span dir={dir()}>{dayName(days[n - 1])}</span>
        </div>
      </div>
    </Card>
  );
};
