import React, { Suspense } from 'react';
import { lazy } from '../../lazy';
import { dir, t } from '../../i18n';
import { openSplash } from '../../splash';

const ReportDialog = lazy(() => import('./ReportDialog'));

/** What broke and where in the code. Addresses are cut to the file name: they can hold a table or a sign-in code. */
const describe = (error: unknown): string =>
  (error instanceof Error ? (error.stack ?? String(error)) : String(error))
    .replace(/https?:\/\/[^\s)]*\/([^\s/?)]*)[^\s:)]*/g, '$1')
    .slice(0, 1000);

/** Shown instead of an empty page when the game breaks. Nothing is sent unless the player presses send. */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error?: string; reporting?: boolean }
> {
  state: { error?: string; reporting?: boolean } = {};

  static getDerivedStateFromError(error: unknown) {
    return { error: describe(error) };
  }

  componentDidCatch() {
    openSplash();
  }

  render() {
    const { error, reporting } = this.state;
    if (error === undefined) return this.props.children;
    return (
      <div
        dir={dir()}
        data-testid="crash-screen"
        className="kammelhom-lobby-bg camp-night h-dvh w-screen overflow-y-auto flex p-4"
      >
        <div className="lobby-panel w-full max-w-sm m-auto">
          <div className="p-5 pb-6 flex flex-col gap-3.5 text-center">
            <h1 className="text-xl font-bold">{t('صار خطأ في اللعبة')}</h1>
            <p className="mb-1 text-base font-semibold leading-relaxed">
              {t('حدّث الصفحة، وإذا كنت في صكة تقدر ترجع لها.')}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-go h-14 rounded-xl text-lg font-bold cursor-pointer"
            >
              {t('تحديث الصفحة')}
            </button>
            <button
              type="button"
              data-testid="crash-report"
              onClick={() => this.setState({ reporting: true })}
              className="btn-sand h-12 rounded-xl text-base font-bold cursor-pointer"
            >
              {t('إرسال بلاغ عن الخطأ')}
            </button>
          </div>
        </div>
        {reporting && (
          <Suspense>
            <ReportDialog error={error} onClose={() => this.setState({ reporting: false })} />
          </Suspense>
        )}
      </div>
    );
  }
}
