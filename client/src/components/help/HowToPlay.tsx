import React, { useEffect, useRef, useState } from 'react';
import type { Rank, Suit } from '@kammelhom/engine';
import { t } from '../../i18n';
import { PlayingCard } from '../cards/PlayingCard';
import { LobbyDialog } from '../lobby/LobbyParts';
import { LessonRug } from './LessonRug';
import '../../styles/howto.css';

interface HowToPlayProps {
  canPlay?: boolean;
  /** Not at a table. */
  onTry?: () => void;
  onClose: () => void;
}

/** Strongest first, with what each card is worth. */
const PLAIN: [Rank, number][] = [['A', 11], ['10', 10], ['K', 4], ['Q', 3], ['J', 2], ['9', 0], ['8', 0], ['7', 0]];
const TRUMP: [Rank, number][] = [['J', 20], ['9', 14], ['A', 11], ['10', 10], ['K', 4], ['Q', 3], ['8', 0], ['7', 0]];

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-2.5">
    <h3 className="text-lg font-bold text-[#f0c662]">{title}</h3>
    {children}
  </section>
);

const Order: React.FC<{ lesson: string; label: string; suit: Suit; cards: [Rank, number][] }> = ({ lesson, label, suit, cards }) => (
  <div data-lesson={lesson} className="howto-row">
    <h4 className="mb-1.5 text-sm font-bold text-[#d9c7a4]">{label}</h4>
    <ol className="flex justify-between">
      {cards.map(([rank, worth]) => (
        <li key={rank} className="min-w-0 flex flex-col items-center">
          <PlayingCard card={{ id: `${rank}-${suit}`, suit, rank }} size="xs" />
          <span className="mt-1 text-sm font-bold">{worth}</span>
        </li>
      ))}
    </ol>
  </div>
);

const Terms: React.FC<{ rows: [string, string, string][] }> = ({ rows }) => (
  <dl className="flex flex-col gap-2">
    {rows.map(([name, text, lesson]) => (
      <div key={name} data-lesson={lesson} className="howto-row">
        <dt className="inline font-bold text-[#f0c662]">{name}: </dt>
        <dd className="inline">{text}</dd>
      </div>
    ))}
  </dl>
);

/** The row being read: from the first one at the top of the page to the last one at its end. */
function rowInView(text: HTMLElement): string {
  const page = text.closest('.lobby-scroll')!;
  const rug = text.previousElementSibling!.getBoundingClientRect();
  const box = page.getBoundingClientRect();
  const top = rug.width < box.width * 0.7 ? box.top : rug.bottom;
  const line = top + (box.bottom - top) * (page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight));
  const rows = [...text.querySelectorAll<HTMLElement>('[data-lesson]')];
  return (rows.filter((row) => row.getBoundingClientRect().top <= line).pop() ?? rows[0]).dataset.lesson!;
}

/** The rules of this game in one read, for someone who never played. A small rug above them acts out the row being read. */
const HowToPlay: React.FC<HowToPlayProps> = ({ canPlay, onTry, onClose }) => {
  const text = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState('idea');

  useEffect(() => {
    const page = text.current!.closest('.lobby-scroll')!;
    let last = 'idea';
    const read = () => {
      const row = rowInView(text.current!);
      if (row !== last) setNow((last = row));
    };
    page.addEventListener('scroll', read, { passive: true });
    return () => page.removeEventListener('scroll', read);
  }, []);

  // Set here, so a row does not need to know which one is read
  useEffect(() => {
    for (const row of text.current!.querySelectorAll<HTMLElement>('[data-lesson]')) row.toggleAttribute('data-now', row.dataset.lesson === now);
  }, [now]);

  const projects: [string, string, number, number, string][] = [
    [t('سرا'), t('3 ورقات ورا بعض من نفس اللون'), 2, 4, 'sira'],
    [t('خمسين'), t('4 ورقات ورا بعض من نفس اللون'), 5, 10, 'fifty'],
    [t('مية'), t('5 ورا بعض، أو أربع عشرات أو أولاد أو بنات أو شياب'), 10, 20, 'hundred'],
    [t('أربع إكك'), t('تنحسب مية في الحكم، وأربعمية في الصن'), 10, 40, 'aces'],
  ];

  return (
    <LobbyDialog title={t('كيف تلعب')} testId="howto-dialog" maxWidth="max-w-xl" onClose={onClose}>
      <div className="howto">
        <LessonRug now={now} />
        <div
          ref={text}
          onClick={(e) => {
            const row = (e.target as Element).closest<HTMLElement>('[data-lesson]');
            if (row) setNow(row.dataset.lesson!);
          }}
          className="flex flex-col gap-6 pt-5 text-base font-semibold leading-relaxed"
        >
          <Section title={t('الفكرة')}>
            <p data-lesson="idea" className="howto-row">{t('أربعة لاعبين، كل اثنين فريق، وخويك جالس قدامك. الفريق اللي يوصل 152 نقطة أول يفوز.')}</p>
          </Section>

          <Section title={t('الشراء')}>
            <p data-lesson="deal" className="howto-row">{t('كل لاعب ياخذ 5 ورقات، وورقة تنكشف على الأرض. بالدور، كل واحد يشتري أو يقول بس. المشتري ياخذ ورقة الأرض، وبعدها الكل يكمل 8 ورقات.')}</p>
            <Terms
              rows={[
                [t('حكم'), t('لون واحد يصير الحكم، ويغلب كل الألوان الثانية.'), 'hokm'],
                [t('صن'), t('ما فيه حكم، ونقاطه أعلى.'), 'sun'],
                [t('أشكل'), t('صن، بس ورقة الأرض تروح لخويك. للموزع واللي على يساره، إلا إذا ورقة الأرض إكة.'), 'ashkal'],
                [t('دبل'), t('الخصم يضاعف نقاط الجولة إذا يشوف أن المشتري بيخسر.'), 'double'],
              ]}
            />
          </Section>

          <Section title={t('قوة الأوراق')}>
            <p>{t('من الأقوى للأضعف، وتحت كل ورقة قيمتها.')}</p>
            <Order lesson="plain" label={t('الصن، والألوان العادية في الحكم')} suit="spades" cards={PLAIN} />
            <Order lesson="trump" label={t('لون الحكم')} suit="hearts" cards={TRUMP} />
          </Section>

          <Section title={t('اللعب')}>
            <ul className="list-disc ps-5 flex flex-col gap-1.5">
              <li data-lesson="follow" className="howto-row">{t('العب من نفس لون أول ورقة إذا عندك منه.')}</li>
              <li data-lesson="ruff" className="howto-row">{t('في الحكم، إذا ما عندك اللون والخصم هو الغالب، لازم تلعب حكم.')}</li>
              <li data-lesson="higher" className="howto-row">{t('إذا الملعوب حكم، العب حكم أعلى منه إذا عندك.')}</li>
              <li data-lesson="trick" className="howto-row">{t('أقوى ورقة تاخذ الأكلة، وصاحبها يبدأ اللي بعدها. آخر أكلة قيمتها 10 زيادة.')}</li>
            </ul>
          </Section>

          <Section title={t('المشاريع')}>
            <p data-lesson="strongest" className="howto-row">{t('أوراق مميزة في يدك تعطيك نقاط. أعلنها قبل أول ورقة تلعبها. وبس الفريق اللي عنده أقوى مشروع ياخذ نقاط مشاريعه.')}</p>
            <table className="w-full text-start text-sm sm:text-base">
              <thead>
                <tr className="text-[#d9c7a4]">
                  <td />
                  <th scope="col" className="w-14 pb-1 text-center">{t('حكم')}</th>
                  <th scope="col" className="w-14 pb-1 text-center">{t('صن')}</th>
                </tr>
              </thead>
              <tbody>
                {projects.map(([name, text, hokm, sun, lesson]) => (
                  <tr key={name} data-lesson={lesson} className="howto-row border-t border-[var(--night-400)]">
                    <th scope="row" className="py-2 text-start font-semibold leading-snug">
                      <span className="block font-bold text-[#f0c662]">{name}</span>
                      {text}
                    </th>
                    <td className="text-center font-bold">{hokm}</td>
                    <td className="text-center font-bold">{sun}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Terms rows={[[t('بلوت'), t('شايب وبنت الحكم في يد وحدة: نقطتين.'), 'baloot']]} />
          </Section>

          <Section title={t('حساب الجولة')}>
            <ul className="list-disc ps-5 flex flex-col gap-1.5">
              <li data-lesson="worth" className="howto-row">{t('جولة الحكم 16 نقطة، وجولة الصن 26، وفوقها المشاريع.')}</li>
              <li data-lesson="fail" className="howto-row">{t('إذا جاب المشتري أقل من خصمه، الخصم ياخذ نقاط الجولة كلها.')}</li>
              <li data-lesson="kaboot" className="howto-row">{t('كبوت: فريق ياخذ كل الأكلات. 25 في الحكم، و44 في الصن.')}</li>
            </ul>
          </Section>

          <Section title={t('أزرار مهمة')}>
            <Terms
              rows={[
                [t('قيد'), t('شفت الخصم لعب غلط؟ قيّد عليه. إذا كنت صح، الجولة لكم. وإذا غلطت، الجولة لهم. في اللعب المحدود ما فيه قيد، لأن اللعبة تمنع الغلط.'), 'qayd'],
                [t('سوا'), t('متأكد أن كل الأكلات الباقية لك؟ اطلبها وأنت تبدأ الأكلة. في اللعب الحر بأي عدد من الورق، وفي اللعب المحدود لازم يكون في يدك 4 ورقات أو أقل.'), 'sawa'],
                [t('إكة'), t('في الحكم، تقول إن ورقتك هي أقوى ورقة باقية من لونها.'), 'ekka'],
              ]}
            />
          </Section>

          {onTry && (
            <button
              type="button"
              data-testid="howto-try"
              disabled={!canPlay}
              onClick={onTry}
              className="btn-go h-12 mb-1 rounded-xl font-bold cursor-pointer"
            >
              {t('جرّب ضد الكمبيوتر')}
            </button>
          )}
        </div>
      </div>
    </LobbyDialog>
  );
};
export default HowToPlay;
