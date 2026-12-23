// Draws a face for every computer player into client/public/assets/faces: node scripts/draw-faces.mjs
import fs from 'node:fs';
import { CHARACTERS } from '../packages/engine/dist/characters.js';

const WOMEN = new Set(
  (
    'lulwa joud reem dana shoug ghala umm-hala noura sara hind lama amal manal wijdan alanoud umm-rayan ' +
    'umm-yazan umm-fahad umm-khalid umm-saad umm-rashid haifa maha budoor aljohara moudi hessa ' +
    'lady-engineer lady-doctor umm-sultan umm-miteb umm-ghazi the-she-wolf the-oryx lady-expert shihana ' +
    'the-queen grandma-noura everyones-mum eagle-eyes'
  ).split(' ')
);
const OUT = new URL('../client/public/assets/faces/', import.meta.url);
const INK = '#140d08';

/** Always the same face for the same name. */
const dice = (id) => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const line = `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"`;
const shape = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${line} ${extra}/>`;
const stroke = (d, color = INK, width = 3.5) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

function face(id, level) {
  const roll = dice(id);
  const pick = (list) => list[Math.floor(roll() * list.length)];
  const isWoman = WOMEN.has(id);
  const isOld = /uncle|grand|veteran|sheikh|colonel/.test(id) || (level >= 3 && roll() < 0.2);
  const isYoung = !isOld && level === 1;
  const skin = pick(['#f0c9a0', '#e3b184', '#d59d6c', '#bf8453', '#9a663d']);
  const hair = isOld ? pick(['#d9d2c6', '#a59d92']) : pick(['#241812', '#3a241a', '#4d3020']);
  const back = pick(['#e8b13a', '#7fa99b', '#d98f5c', '#8fa3bf', '#b7a16f', '#c7b08c', '#8c9a6b', '#a98bb0']);
  const p = [`<rect width="128" height="128" fill="${back}"/>`];

  if (isWoman) {
    const scarf = pick(['#2b211b', '#8a4f5e', '#40685f', '#5a5486', '#efe3cd', '#b9793f', '#41607f', '#7c8a4e']);
    p.push(shape('M8 134C10 104 28 96 34 84C24 40 42 14 64 14C86 14 104 40 94 84C100 96 118 104 120 134Z', scarf));
    p.push(shape('M64 32C82 32 88 46 88 62C88 82 76 96 64 96C52 96 40 82 40 62C40 46 46 32 64 32Z', skin));
    p.push(stroke('M36 88C46 104 80 106 94 88', INK, 3));
    if (roll() < 0.35) p.push(`<path d="M41 52C46 36 58 34 66 34C58 40 48 44 41 52Z" fill="${hair}"/>`);
  } else {
    const robe = pick(['#fbf5e8', '#fbf5e8', '#f0e4cc', '#4b5a66', '#6a5140', '#33302e']);
    p.push(shape('M10 134C12 108 32 100 48 97L80 97C96 100 116 108 118 134Z', robe));
    p.push(shape('M52 84L52 98C56 106 72 106 76 98L76 84Z', skin));
    p.push(stroke('M64 106L64 128', INK, 2.5));
    const wear = isYoung ? pick(['hair', 'cap', 'curls', 'ghutra']) : pick(['ghutra', 'shemagh', 'ghutra', 'shemagh', 'taqiyah', 'hair', 'curls']);
    const isCloth = wear === 'ghutra' || wear === 'shemagh';
    const cloth = wear === 'shemagh' ? 'url(#c)' : '#fffaf0';
    if (isCloth) p.push(shape('M26 112C20 70 26 22 64 20C102 22 108 70 102 112L84 104L84 60L44 60L44 104Z', cloth));
    else p.push(shape('M38 60C33 58 32 72 40 74Z', skin), shape('M90 60C95 58 96 72 88 74Z', skin));
    p.push(shape('M64 28C82 28 89 44 89 62C89 82 77 97 64 97C51 97 39 82 39 62C39 44 46 28 64 28Z', skin));

    const beard = isYoung ? 'none' : pick(['full', 'full', 'short', 'goatee', 'moustache', 'none']);
    if (beard === 'full') p.push(shape('M39 62C40 88 52 101 64 101C76 101 88 88 89 62C86 74 80 76 64 75C48 76 42 74 39 62Z', hair));
    if (beard === 'short') p.push(`<path d="M41 68C43 86 54 95.500 64 95.500C74 95.500 85 86 87 68C82 78 76 79 64 78C52 79 46 78 41 68Z" fill="${hair}" opacity=".55"/>`);
    if (beard === 'goatee') p.push(`<path d="M55 86C56 97 72 97 73 86C68 89 60 89 55 86Z" fill="${hair}"/>`);
    if (beard !== 'none' && beard !== 'short') p.push(`<path d="M50 78C54 70 61 71 64 73C67 71 74 70 78 78C72 77 68 77 64 77C60 77 56 77 50 78Z" fill="${hair}"/>`);

    if (isCloth) {
      p.push(shape('M36 58C38 36 50 32 64 32C78 32 90 36 92 58C98 40 92 14 64 14C36 14 30 40 36 58Z', cloth));
      p.push(stroke('M35 35C46 27 82 27 93 35', INK, 6), stroke('M36 28C47 20 81 20 92 28', INK, 6));
    } else if (wear === 'taqiyah') p.push(shape('M38 46C38 14 90 14 90 46C76 38 52 38 38 46Z', '#fffaf0'), stroke('M42 35C54 29 74 29 86 35', '#c9b68f', 2.5));
    else if (wear === 'cap') {
      const cap = pick(['#40685f', '#41607f', '#e8b13a', '#33302e']);
      p.push(shape('M38 46C36 12 92 12 90 46C76 40 52 40 38 46Z', cap), shape('M40 46C52 38 84 38 104 50C88 50 60 48 40 46Z', cap));
    } else if (wear === 'curls') {
      p.push(shape('M38 52C30 46 34 34 41 33C41 22 53 18 59 22C66 14 80 18 82 26C92 26 97 40 90 52C88 44 84 40 78 42C72 38 66 42 62 40C54 44 46 40 38 52Z', hair));
    } else p.push(shape('M38 54C32 26 48 16 66 17C86 17 96 30 90 54C87 44 84 40 78 38C66 42 52 40 46 38C42 42 40 48 38 54Z', hair));
  }

  // Better players look more sure of themselves
  const brow = level >= 4 ? [50, 53] : level === 1 ? [51, 48] : pick([[50, 50], [51, 49], [50, 52]]);
  p.push(stroke(`M46 ${brow[0]}L58 ${brow[1]}`, isOld ? '#8b8379' : INK, 4), stroke(`M82 ${brow[0]}L70 ${brow[1]}`, isOld ? '#8b8379' : INK, 4));
  const isShaded = level === 5 && roll() < 0.35;
  if (isShaded) p.push(shape('M43 56L62 56C62 68 46 70 43 56ZM85 56L66 56C66 68 82 70 85 56Z', INK), stroke('M60 57L68 57'));
  else {
    if (roll() < 0.12 && level < 5) p.push(stroke('M49 61C51 58 55 58 57 61'), stroke('M71 61C73 58 77 58 79 61'));
    else for (const x of [53, 75]) p.push(`<ellipse cx="${x}" cy="60.500" rx="3.200" ry="4" fill="${INK}"/><circle cx="${x + 1.2}" cy="59" r="1.100" fill="#fff"/>`);
    if (isWoman) p.push(stroke('M47 58L50 57', INK, 2.5), stroke('M81 58L78 57', INK, 2.5));
    if (roll() < (isOld ? 0.45 : 0.2)) p.push(`<g fill="none" ${line}><circle cx="53" cy="61" r="9"/><circle cx="75" cy="61" r="9"/><path d="M62 60h4"/></g>`);
  }
  p.push(stroke('M64 62C62 68 62 70 66 70', '#00000066', 2.5));
  p.push(pick([
    stroke('M56 82C60 87 68 87 72 82'),
    stroke('M57 83C62 85 68 85 73 81'),
    shape('M55 81C59 90 69 90 73 81Z', '#fff'),
    stroke('M58 83L70 83'),
  ]));
  const check = '<defs><pattern id="c" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#fffaf0"/><path d="M0 0h4.500v4.500H0zM4.500 4.500H9V9H4.500z" fill="#b4483a"/></pattern></defs>';
  const body = p.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${body.includes('url(#c)') ? check : ''}${body}</svg>\n`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const { id, level } of CHARACTERS) fs.writeFileSync(new URL(`${id}.svg`, OUT), face(id, level));
console.log(`${CHARACTERS.length} faces`);
