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
      title: 'وصل التحديث الكبير 🎉',
      points: [
        '🏆 **وش رتبتك؟** سجّل دخولك، العب 5 صكات تنافسية، وتطلع لك.',
        '🤝 **الناس قبل الكمبيوتر.** اللي ينتظر ياخذ المقعد أول.',
        '😂 **تعابير رسمناها لكم،** ورسالتك تطلع جنب صورتك.',
        '⚙️ **على كيفك:** مستوى الصوت، ولون البساط، واللعب بضغطة وحدة.',
        '🔥 **حركات وأصوات جديدة** للشراء والمشاريع والكبوت.',
        '⚠️ **كمّل صكتك.** إذا طلعت من صكة سريعة أو تنافسية، تنحسب عليك خسارة.',
      ],
    },
    en: {
      title: 'The big update is here',
      points: [
        '**What is your rank?** Sign in, play 5 ranked matches and find out.',
        '**People before computers.** Whoever is waiting gets the seat first.',
        '**Emotes drawn for you,** and your message appears next to your picture.',
        '**Your way:** volume, rug colour and one-tap play.',
        '**New effects and sounds** for bids, projects and Kaboot.',
        '**Finish your match.** Leaving a quick or ranked one counts as a loss.',
      ],
    },
  },
];
