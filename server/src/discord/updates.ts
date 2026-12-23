export interface UpdateText {
  title: string;
  points: string[];
}

export interface UpdateNote {
  /** The day and a word, such as '2026-12-23-ranks'. Never changes once released: it marks the note as posted. */
  id: string;
  ar: UpdateText;
  en: UpdateText;
}

/** What players notice in each version, newest first. A new one is posted on Discord after its release. */
export const UPDATES: UpdateNote[] = [
  {
    id: '2026-12-23-ranks',
    ar: {
      title: 'رتب جديدة، وكمبيوتر بخمسة مستويات',
      points: [
        'صارت الرتب 8، من برونزي إلى كمّلهم. تطلع رتبتك بعد أول 5 صكات لك في الموسم.',
        'بعد كل صكة تنافسية تشوف ليش زادت نقاطك أو نقصت: النتيجة وقوة الخصوم ولعبك.',
        '150 لاعب كمبيوتر بخمسة مستويات، من مبتدئ إلى أسطورة، وعليهم دايماً علامة كمبيوتر.',
        'في الأونلاين ندوّر لك لاعبين من مستواك، وإذا ما اكتملت الجلسة خلال 15 ثانية يكمّلها الكمبيوتر.',
        'إذا طلعت من صكة أونلاين قبل ما تخلص، تنحسب عليك خسارة.',
        'صار التعليق أقل وقت توزيع الورق وفتح نافذة القيد.',
      ],
    },
    en: {
      title: 'New ranks, and computer players with five levels',
      points: [
        'There are now 8 ranks, from Bronze to Kammelhom. Yours appears after your first 5 matches of the season.',
        'After each ranked match you see why your points went up or down: the result, the opponents and your play.',
        '150 computer players with five levels, from Beginner to Legend, always marked as computers.',
        'Online looks for players of your level. If the table is not full within 15 seconds, computer players fill it.',
        'Leaving an online match before it ends counts as a loss.',
        'Shorter freezes when cards are dealt and when the Qayd window opens.',
      ],
    },
  },
  {
    id: '2026-12-23-new-look',
    ar: {
      title: 'شكل جديد للجلسة',
      points: [
        'سجادة مربعة وورق أكبر وخطوط سوداء.',
        'اضغط الورقة مرة ترتفع، ومرة ثانية تنلعب. وتقدر تسحبها بعد.',
        'ورق المشاريع والسوا ينرمي قدام صاحبه.',
        'في اللعب الحر تقدر تطلب سوا بأي عدد من الورق وأنت تبدأ الأكلة.',
        'نافذة القيد تغيّرت: اضغط الورقة الغلط، وبعدها اختر المخالفة.',
        'صفحة «كيف تلعب» في القائمة، للي يبي يتعلم البلوت.',
      ],
    },
    en: {
      title: 'A new look for the table',
      points: [
        'A square rug, bigger cards and black outlines.',
        'Tap a card once to raise it and again to play it. You can also drag it.',
        'The cards of projects and Sawa are thrown down in front of their player.',
        'In Free mode you can call Sawa with any number of cards when you lead the trick.',
        'A new Qayd window: tap the wrong card, then choose what was wrong with it.',
        'A "How to play" page in the menu, for anyone learning Baloot.',
      ],
    },
  },
];
