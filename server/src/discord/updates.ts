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
    id: '2026-12-24-ranks-and-settings',
    ar: {
      title: 'رتب جديدة وإعدادات وتعابير',
      points: [
        'التنافسي مفتوح لكل من عنده حساب: 8 رتب، ورتبتك تطلع بعد أول 5 صكات على حسب لعبك ونتايجك.',
        'في اللعب السريع والتنافسي، أي لاعب ينتظر ياخذ المقعد قبل الكمبيوتر. وإذا طلع أحد يكمّل مكانه كمبيوتر بمستواه.',
        'إعدادات جديدة تفتحها حتى وأنت تلعب: مستوى كل صوت، ولون البساط، ولعب الورقة بضغطة وحدة.',
        'تعابير مرسومة للعبة، ورسالتك في الدردشة تطلع جنب صورتك.',
        'حركات وأصوات جديدة للشراء والمشاريع والكبوت ونهاية الصكة.',
        'إذا طلعت من صكة سريعة أو تنافسية قبل ما تخلص، تنحسب عليك خسارة.',
      ],
    },
    en: {
      title: 'New ranks, settings and emotes',
      points: [
        'Ranked is open to everyone with an account: 8 ranks, and yours appears after 5 matches, based on your play and results.',
        'In quick play and ranked, anyone who is waiting gets a seat before a computer. If someone leaves, a computer of their level takes over.',
        'New settings that also open during a match: the volume of each sound, the rug colour and playing a card with one tap.',
        'Emotes drawn for the game, and your chat message appears next to your picture.',
        'New effects and sounds for bids, projects, Kaboot and the end of a match.',
        'Leaving a quick or ranked match before it ends counts as a loss.',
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
