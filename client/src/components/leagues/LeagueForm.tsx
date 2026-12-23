import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { League, NewLeague } from '@kammelhom/engine';
import { api } from '../../online/api';
import { count, day } from '../../online/text';
import { t } from '../../i18n';
import { Choice, LobbyDialog } from '../lobby/LobbyParts';
import { DAY, DateField, LABEL, Problem, Spinner, dateToMs, useAction } from '../lobby/OnlineParts';

export const NAME = { min: 2, max: 30 };
export const MAX_LENGTH = 365 * DAY;
const LENGTHS = [7, 14, 30, 90];
const TIMES = [10, 15, 30, 0] as const;

const NumberField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, onChange }) => (
  <label className="flex flex-col justify-end gap-1.5 min-w-0">
    <span className={LABEL}>{label}</span>
    <input
      type="number"
      inputMode="numeric"
      required
      step={1}
      min={min}
      max={max}
      value={Number.isNaN(value) ? '' : value}
      onChange={(e) => onChange(e.target.valueAsNumber)}
      className="lobby-field select-text h-12 min-w-0 w-full rounded-xl px-3 text-base font-bold text-center"
    />
  </label>
);

const Group: React.FC<{ label: string; className: string; children: React.ReactNode }> = ({ label, className, children }) => (
  <div role="group" aria-label={label}>
    <div className={`${LABEL} mb-1.5`}>{label}</div>
    <div className={`grid gap-2 ${className}`}>{children}</div>
  </div>
);

/** A new season for friends. A name is enough; the rest has the usual values. */
export const LeagueForm: React.FC<{ onCreated: (league: League) => void; onClose: () => void }> = ({ onCreated, onClose }) => {
  const [today] = useState(() => new Date().setHours(0, 0, 0, 0));
  const [name, setName] = useState('');
  const [start, setStart] = useState(today);
  const [days, setDays] = useState(30);
  const [rules, setRules] = useState<NewLeague['rules']>({ ruleMode: 'qayd', turnTimeoutSec: 15, targetScore: 152 });
  const [points, setPoints] = useState<NewLeague['points']>({ win: 3, loss: 0, kabootBonus: 1 });
  const [maxMembers, setMaxMembers] = useState(16);
  const { busy, error, run } = useAction();

  const lossTooHigh = points.loss >= points.win;
  const startsAt = start === today ? Date.now() : start;

  return (
    <LobbyDialog title={t('دوري جديد')} testId="league-form-dialog" maxWidth="max-w-md" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const league: NewLeague = { name: name.trim(), startsAt, endsAt: startsAt + days * DAY, rules, points, maxMembers };
          const done = await run(api<{ league: League }>('POST', '/leagues', league));
          if (done) onCreated(done.league);
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>{t('اسم الدوري')}</span>
          <input
            required
            data-testid="league-name"
            minLength={NAME.min}
            maxLength={NAME.max}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="lobby-field select-text h-12 rounded-xl px-3.5 text-base font-bold"
          />
        </label>

        <Group label={t('المدة')} className="grid-cols-4">
          {LENGTHS.map((n) => (
            <Choice key={n} selected={days === n} onClick={() => setDays(n)} className="px-1">
              {count(n, 'day')}
            </Choice>
          ))}
        </Group>
        <p className="-mt-2 text-sm font-semibold text-[#d9c7a4]">
          {start === today ? t('يبدأ الحين وينتهي {0}', day(startsAt + days * DAY)) : t('من {0} إلى {1}', day(startsAt), day(startsAt + days * DAY))}
        </p>

        <details className="group">
          <summary
            data-testid="league-more"
            className="lobby-switch min-h-11 flex items-center gap-2 rounded-lg text-base font-bold cursor-pointer list-none [&::-webkit-details-marker]:hidden"
          >
            <ChevronDown className="w-5 h-5 transition-transform group-open:rotate-180" aria-hidden="true" />
            {t('خيارات أكثر')}
          </summary>
          <div className="pt-3 flex flex-col gap-4">
            <DateField
              label={t('تاريخ البداية')}
              value={start}
              min={today}
              max={today + 89 * DAY}
              onChange={(d) => setStart(dateToMs(d))}
            />
            <Group label={t('نوع اللعب')} className="grid-cols-2">
              {(['qayd', 'guided'] as const).map((ruleMode) => (
                <Choice key={ruleMode} selected={rules.ruleMode === ruleMode} onClick={() => setRules({ ...rules, ruleMode })}>
                  {ruleMode === 'qayd' ? t('حر') : t('محدود')}
                </Choice>
              ))}
            </Group>
            <Group label={t('وقت الدور')} className="grid-cols-4">
              {TIMES.map((turnTimeoutSec) => (
                <Choice
                  key={turnTimeoutSec}
                  selected={rules.turnTimeoutSec === turnTimeoutSec}
                  onClick={() => setRules({ ...rules, turnTimeoutSec })}
                >
                  {turnTimeoutSec === 0 ? t('مفتوح') : t('{0}ث', turnTimeoutSec)}
                </Choice>
              ))}
            </Group>
            <div className="grid grid-cols-2 gap-2.5">
              <NumberField
                label={t('الصكة إلى')}
                min={1}
                max={1000}
                value={rules.targetScore}
                onChange={(targetScore) => setRules({ ...rules, targetScore })}
              />
              <NumberField label={t('أقصى عدد لاعبين')} min={4} max={64} value={maxMembers} onChange={setMaxMembers} />
            </div>
            <Group label={t('نقاط الدوري')} className="grid-cols-3">
              <NumberField label={t('الفوز')} min={1} max={10} value={points.win} onChange={(win) => setPoints({ ...points, win })} />
              <NumberField label={t('الخسارة')} min={-10} max={10} value={points.loss} onChange={(loss) => setPoints({ ...points, loss })} />
              <NumberField
                label={t('كل كبوت')}
                min={0}
                max={10}
                value={points.kabootBonus}
                onChange={(kabootBonus) => setPoints({ ...points, kabootBonus })}
              />
            </Group>
            {lossTooHigh && (
              <p role="alert" className="text-sm font-bold text-[#f0c662]">
                {t('نقاط الخسارة لازم تكون أقل من نقاط الفوز')}
              </p>
            )}
          </div>
        </details>

        <Problem error={error} />
        <button
          type="submit"
          data-testid="league-create"
          disabled={busy || name.trim().length < NAME.min || lossTooHigh}
          className="btn-go h-14 mb-1 rounded-xl text-lg font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          {busy && <Spinner />}
          {t('إنشاء الدوري')}
        </button>
      </form>
    </LobbyDialog>
  );
};
