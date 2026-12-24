import React, { Suspense, useState } from 'react';
import { SUIT_SYMBOLS, type FinishedGameDetail, type FinishedRound, type SavedReplay, type Seat, type RoundOutcome } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, dayAndTime, playerName, span } from '../../online/text';
import { t } from '../../i18n';
import { lazy } from '../../lazy';
import { Button, Card, ConfirmBox, Failed, KIND_NAMES, Loading, Page, Person, QUIET, Row, showDone } from '../ui';
import { href } from '../route';
import { Facts } from './Report';
import { REASONS } from './Reports';
import '../english/sections';

const OUTCOMES: Record<RoundOutcome, string> = {
  normal: '',
  khosara: 'خسران',
  kaboot: 'كبوت',
  gahwa: 'قهوة',
  qayd_valid: 'قيد صحيح',
  qayd_false: 'قيد غلط',
  sawa: 'سوا',
};
const DOUBLES: Record<string, string> = { 2: 'دبل', 3: 'ثري', 4: 'فور', gahwa: 'قهوة' };

/** "حكم ♠ · دبل · كبوت" */
const contractOf = ({ mode, trump, double, outcome }: FinishedRound): string =>
  [
    mode === 'sun' ? t('صن') : `${t('حكم')}${trump ? ` ${SUIT_SYMBOLS[trump]}` : ''}`,
    DOUBLES[double] && t(DOUBLES[double]),
    outcome !== 'gahwa' && OUTCOMES[outcome] && t(OUTCOMES[outcome]),
  ].filter(Boolean).join(' · ');

const Replay = lazy(() => import('../../components/replay/Replay').then((m) => ({ default: m.Replay })));

const ReplayTable = lazy(() => import('../../components/replay/ReplayTable'));

const Watched: React.FC<{ game: FinishedGameDetail; onClose: () => void }> = ({ game, onClose }) => {
  const { data, error, reload } = useApi<SavedReplay>(`/admin/past-games/${encodeURIComponent(game.id)}/replay`);
  if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={2} />;
  if (!data.replay?.length) return <p className={QUIET}>{t('هذي الصكة ما انحفظت أوراقها')}</p>;
  if (data.film) return <Suspense fallback={<Loading rows={2} />}><ReplayTable saved={{ ...data, film: data.film }} onClose={onClose} /></Suspense>;
  // Whoever left first sat there first
  const names = Object.fromEntries([...game.people].sort((a, b) => Number(!a.left) - Number(!b.left)).map((p) => [p.seat, playerName(p.name)]));
  return <Suspense fallback={<Loading rows={2} />}><Replay rounds={data.replay} names={names as Partial<Record<Seat, string>>} /></Suspense>;
};

const PastGame: React.FC<{ id: string }> = ({ id }) => {
  const { data, error, reload } = useApi<{ game: FinishedGameDetail }>(`/admin/past-games/${encodeURIComponent(id)}`);
  const [asking, setAsking] = useState(false);
  const [watching, setWatching] = useState(false);
  const game = data?.game;
  const buyerName = (seat: number) => {
    const p = game!.people.find((x) => x.seat === seat);
    return p ? playerName(p.name) : t('كمبيوتر');
  };
  return (
    <Page title={game ? t(KIND_NAMES[game.kind]) : t('صكة')} back={href('games', 'past')} onRefresh={reload}>
      {error &&
        (error.code === 'NOT_FOUND' ? (
          <p className="adm-card p-5 text-base font-semibold">{t('ما لقينا هذي الصكة. يمكن للحين شغالة، أو كانت ضد الكمبيوتر، أو مر عليها 90 يوم.')}</p>
        ) : (
          <Failed error={error} onRetry={() => void reload()} />
        ))}
      {!game && !error && <Loading />}
      {game && (
        <div className="grid gap-4 lg:grid-cols-2 items-start" data-testid="admin-past-detail">
          <div className="flex flex-col gap-4 min-w-0">
            <Card>
              <div className="grid grid-cols-2 gap-3">
                {([0, 1] as const).map((side) => (
                  <div key={side} className="online-row rounded-xl p-3 flex flex-col gap-2.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl font-bold tabular-nums">{game.score[side]}</span>
                      {game.winner === (side === 0 ? 'us' : 'them') && <span className="adm-mark" data-warn>{t('فازوا')}</span>}
                    </div>
                    {[side, side + 2].map((seat) => {
                      const here = game.people.filter((p) => p.seat === seat);
                      const isEmpty = here.every((p) => p.left);
                      return (
                        <React.Fragment key={seat}>
                          {here.map((p) => {
                            const points = game.points?.[p.id];
                            return (
                              <Person key={p.id} person={p} small>
                                {p.left && <span className="block text-sm font-semibold text-[#f0c662]">{t('طلع قبل النهاية')}</span>}
                                {points && <bdi dir="ltr" className={`${QUIET} block tabular-nums`}>{points[0]} → {points[1]}</bdi>}
                              </Person>
                            );
                          })}
                          {isEmpty && <span className={QUIET}>{t('كمبيوتر')}</span>}
                        </React.Fragment>
                      );
                    })}
                  </div>
                ))}
              </div>
              <Facts
                facts={[
                  [t('بدت'), dayAndTime(game.startedAt)],
                  [t('المدة'), span(game.endedAt - game.startedAt)],
                  [t('اللعب إلى'), count(game.target, 'point')],
                  [t('الفايز'), game.winner ? undefined : t('ما فاز أحد')],
                  [t('خاصة'), game.private && game.kind === 'friends' ? t('نعم') : undefined],
                ]}
              />
              {game.undone && <p className="text-sm font-bold text-[#f0c662]">{t('انلغت نتيجتها، وما تأثرت نقاط أحد.')}</p>}
              {game.canUndo && <Button data-testid="admin-undo-match" onClick={() => setAsking(true)}>{t('الغِ نتيجتها')}</Button>}
            </Card>
            <Card title={t('بلاغات من هذي الصكة')}>
              {game.reports.length === 0 ? (
                <p className={QUIET}>{t('ما فيه بلاغات')}</p>
              ) : (
                game.reports.map((r) => (
                  <Row key={r.id} href={href('reports', r.id)}>
                    <span className="flex-1 min-w-0 leading-snug">
                      <bdi className="block text-base font-bold truncate">{playerName(r.about.name)}</bdi>
                      <span className={QUIET}>{t(REASONS[r.reason])} · {dayAndTime(r.at)}</span>
                    </span>
                  </Row>
                ))
              )}
            </Card>
          </div>
          <div className="flex flex-col gap-4 min-w-0">
          <Card title={t('شف الصكة')} testId="admin-replay">
            {watching ? <Watched game={game} onClose={() => setWatching(false)} /> : <Button kind="main" data-testid="admin-open-replay" onClick={() => setWatching(true)}>{t('اعرض الأوراق')}</Button>}
          </Card>
          <Card title={t('الجولات')}>
            {game.rounds.length === 0 ? (
              <p className={QUIET}>{t('وقفت قبل تخلص أول جولة')}</p>
            ) : (
              <ol className="flex flex-col gap-2">
                {game.rounds.map((r, i) => (
                  <li key={i} className="online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3 leading-snug">
                    <span className="text-base font-bold tabular-nums w-6 shrink-0">{i + 1}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-base font-bold">{contractOf(r)}</span>
                      <span className={`${QUIET} block truncate`}>{t('اشترى {0}', `\u2068${buyerName(r.buyer)}\u2069`)}</span>
                    </span>
                    <span className="text-end shrink-0">
                      <span className="block text-base font-bold tabular-nums">{r.points[0]} : {r.points[1]}</span>
                      <span className={`${QUIET} block tabular-nums`}>{r.total[0]} : {r.total[1]}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          </div>
        </div>
      )}
      {asking && (
        <ConfirmBox
          title={t('إلغاء نتيجة هذي الصكة؟')}
          verb={t('ألغها')}
          request={() => api('POST', `/admin/past-games/${encodeURIComponent(id)}/undo`)}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            showDone(t('انلغت النتيجة'));
            void reload();
          }}
        >
          <p>{t('ترجع نقاط الأربعة كأنهم ما لعبوها: اللي خسر ترجع له نقاطه، واللي فاز تنشال منه. ما ينفع ترجّعها بعدين.')}</p>
        </ConfirmBox>
      )}
    </Page>
  );
};
export default PastGame;
