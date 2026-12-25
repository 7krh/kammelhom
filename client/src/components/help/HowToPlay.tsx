import React from 'react';
import type { Rank, Suit } from '@kammelhom/engine';
import { t } from '../../i18n';
import { PlayingCard } from '../cards/PlayingCard';
import { LobbyDialog } from '../lobby/LobbyParts';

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

const Order: React.FC<{ label: string; suit: Suit; cards: [Rank, number][] }> = ({ label, suit, cards }) => (
  <div>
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

const Terms: React.FC<{ rows: [string, string][] }> = ({ rows }) => (
  <dl className="flex flex-col gap-2">
    {rows.map(([name, text]) => (
      <div key={name}>
        <dt className="inline font-bold text-[#f0c662]">{name}: </dt>
        <dd className="inline">{text}</dd>
      </div>
    ))}
  </dl>
);

/** The rules of this game in one read, for someone who never played. */
const HowToPlay: React.FC<HowToPlayProps> = ({ canPlay, onTry, onClose }) => {
  const projects: [string, string, number, number][] = [
    [t('سرا'), t('3 ورقات ورا بعض من نفس اللون'), 2, 4],
    [t('خمسين'), t('4 ورقات ورا بعض من نفس اللون'), 5, 10],
    [t('مية'), t('5 ورا بعض، أو أربع عشرات أو أولاد أو بنات أو شياب'), 10, 20],
    [t('أربع إكك'), t('تنحسب مية في الحكم، وأربعمية في الصن'), 10, 40],
  ];

  return (
    <LobbyDialog title={t('كيف تلعب')} testId="howto-dialog" maxWidth="max-w-xl" onClose={onClose}>
      <div className="flex flex-col gap-6 text-base font-semibold leading-relaxed">
        <Section title={t('الفكرة')}>
          <p>{t('أربعة لاعبين، كل اثنين فريق، وخويك جالس قدامك. الفريق اللي يوصل 152 نقطة أول يفوز.')}</p>
        </Section>

        <Section title={t('الشراء')}>
          <p>{t('كل لاعب ياخذ 5 ورقات، وورقة تنكشف على الأرض. بالدور، كل واحد يشتري أو يقول بس. المشتري ياخذ ورقة الأرض، وبعدها الكل يكمل 8 ورقات.')}</p>
          <Terms
            rows={[
              [t('حكم'), t('لون واحد يصير الحكم، ويغلب كل الألوان الثانية.')],
              [t('صن'), t('ما فيه حكم، ونقاطه أعلى.')],
              [t('أشكل'), t('صن، بس ورقة الأرض تروح لخويك. للموزع واللي على يساره، إلا إذا ورقة الأرض إكة.')],
              [t('دبل'), t('الخصم يضاعف نقاط الجولة إذا يشوف أن المشتري بيخسر.')],
            ]}
          />
        </Section>

        <Section title={t('قوة الأوراق')}>
          <p>{t('من الأقوى للأضعف، وتحت كل ورقة قيمتها.')}</p>
          <Order label={t('الصن، والألوان العادية في الحكم')} suit="spades" cards={PLAIN} />
          <Order label={t('لون الحكم')} suit="hearts" cards={TRUMP} />
        </Section>

        <Section title={t('اللعب')}>
          <ul className="list-disc ps-5 flex flex-col gap-1.5">
            <li>{t('العب من نفس لون أول ورقة إذا عندك منه.')}</li>
            <li>{t('في الحكم، إذا ما عندك اللون والخصم هو الغالب، لازم تلعب حكم.')}</li>
            <li>{t('إذا الملعوب حكم، العب حكم أعلى منه إذا عندك.')}</li>
            <li>{t('أقوى ورقة تاخذ الأكلة، وصاحبها يبدأ اللي بعدها. آخر أكلة قيمتها 10 زيادة.')}</li>
          </ul>
        </Section>

        <Section title={t('المشاريع')}>
          <p>{t('أوراق مميزة في يدك تعطيك نقاط. أعلنها قبل أول ورقة تلعبها. وبس الفريق اللي عنده أقوى مشروع ياخذ نقاط مشاريعه.')}</p>
          <table className="w-full text-start text-sm sm:text-base">
            <thead>
              <tr className="text-[#d9c7a4]">
                <td />
                <th scope="col" className="w-14 pb-1 text-center">{t('حكم')}</th>
                <th scope="col" className="w-14 pb-1 text-center">{t('صن')}</th>
              </tr>
            </thead>
            <tbody>
              {projects.map(([name, text, hokm, sun]) => (
                <tr key={name} className="border-t border-[var(--night-400)]">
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
          <Terms rows={[[t('بلوت'), t('شايب وبنت الحكم في يد وحدة: نقطتين.')]]} />
        </Section>

        <Section title={t('حساب الجولة')}>
          <ul className="list-disc ps-5 flex flex-col gap-1.5">
            <li>{t('جولة الحكم 16 نقطة، وجولة الصن 26، وفوقها المشاريع.')}</li>
            <li>{t('إذا جاب المشتري أقل من خصمه، الخصم ياخذ نقاط الجولة كلها.')}</li>
            <li>{t('كبوت: فريق ياخذ كل الأكلات. 25 في الحكم، و44 في الصن.')}</li>
          </ul>
        </Section>

        <Section title={t('أزرار مهمة')}>
          <Terms
            rows={[
              [t('قيد'), t('شفت الخصم لعب غلط؟ قيّد عليه. إذا كنت صح، الجولة لكم. وإذا غلطت، الجولة لهم. في اللعب المحدود ما فيه قيد، لأن اللعبة تمنع الغلط.')],
              [t('سوا'), t('متأكد أن كل الأكلات الباقية لك؟ اطلبها وأنت تبدأ الأكلة. في اللعب الحر بأي عدد من الورق، وفي اللعب المحدود لازم يكون في يدك 4 ورقات أو أقل.')],
              [t('إكة'), t('في الحكم، تقول إن ورقتك هي أقوى ورقة باقية من لونها.')],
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
    </LobbyDialog>
  );
};
export default HowToPlay;
