// Draws the emotes into client/public/assets/emotes: node scripts/draw-emotes.mjs
import fs from 'node:fs';

const OUT = new URL('../client/public/assets/emotes/', import.meta.url);
const INK = '#140d08';
const SKIN = '#e3b184';
const DARK_SKIN = '#bf8453';
const CLOTH = '#fffaf0';
const GOLD = '#eab43c';
const RED = '#c8503c';

const line = (width = 6) => `stroke="${INK}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;
const shape = (d, fill, width) => `<path d="${d}" fill="${fill}" ${line(width)}/>`;
const stroke = (d, color = INK, width = 6) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x, y, r, fill = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const at = (x, y, turn, body, scale = 1) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${body}</g>`;

/** A man in a ghutra, with only the features changing. */
const face = (features, skin = SKIN) =>
  shape('M10 119C4 70 10 8 64 8C118 8 124 70 118 119L98 110L30 110Z', CLOTH) +
  shape('M64 36C94 36 103 54 103 74C103 100 86 118 64 118C42 118 25 100 25 74C25 54 34 36 64 36Z', skin) +
  shape('M22 66C24 44 42 45 64 45C86 45 104 44 106 66C116 38 100 8 64 8C28 8 12 38 22 66Z', CLOTH) +
  stroke('M20 35C42 24 86 24 108 35', INK, 10) +
  features;

/** Joined strokes with one outline around all of them. */
const limb = (parts, skin) =>
  parts.map(([d, w]) => stroke(d, INK, w + 11)).join('') + parts.map(([d, w]) => stroke(d, skin, w)).join('');
/** An open hand pointing up, wrist at 0 0. */
const hand = (skin, sleeve) =>
  limb([['M0 6V-14', 24], ['M-15 -22V-46', 6], ['M-5 -24V-55', 6], ['M5 -24V-53', 6], ['M15 -22V-43', 6], ['M12 -6L27 -22', 7], ['M-8 -18H8', 20]], skin) +
  shape('M-20 4H20V26H-20Z', sleeve);

const PICTURES = {
  laugh: face(
    stroke('M37 75C40 63 52 63 55 75') + stroke('M73 75C76 63 88 63 91 75') +
      shape('M40 84C44 84 84 84 88 84C88 102 78 110 64 110C50 110 40 102 40 84Z', '#7d2a22', 5) +
      `<path d="M44 86.500H84V92H45Z" fill="#fff"/><path d="M50 104C56 97 72 97 78 104C70 109 58 109 50 104Z" fill="#e58a74"/>` +
      shape('M22 78C12 88 12 98 20 99C28 100 30 90 22 78Z', '#8cc4d6', 4) + shape('M106 78C116 88 116 98 108 99C100 100 98 90 106 78Z', '#8cc4d6', 4)
  ),
  wow: face(
    stroke('M37 58C41 52 49 52 53 56', INK, 5) + stroke('M91 58C87 52 79 52 75 56', INK, 5) +
      `<g fill="#fff" ${line(4.5)}><circle cx="46" cy="75" r="11"/><circle cx="82" cy="75" r="11"/></g>` + dot(46, 75, 5) + dot(82, 75, 5) +
      shape('M64 90C72 90 75 95 75 101C75 108 70 112 64 112C58 112 53 108 53 101C53 95 56 90 64 90Z', '#7d2a22', 5),
    '#f0c9a0'
  ),
  sad: face(
    stroke('M35 70L53 61') + stroke('M93 70L75 61') + dot(47, 80, 5.5) + dot(81, 80, 5.5) + dot(49, 78, 1.8, '#fff') + dot(83, 78, 1.8, '#fff') +
      stroke('M49 104C55 95 73 95 79 104') + shape('M88 84C79 95 80 104 88 105C96 104 97 95 88 84Z', '#8cc4d6', 4.5)
  ),
  angry: face(
    `<ellipse cx="38" cy="92" rx="9" ry="7" fill="${RED}" opacity=".55"/><ellipse cx="90" cy="92" rx="9" ry="7" fill="${RED}" opacity=".55"/>` +
      stroke('M34 61L55 71', INK, 7) + stroke('M94 61L73 71', INK, 7) + dot(47, 80, 5.5) + dot(81, 80, 5.5) +
      stroke('M48 102C52 95 58 95 61 100C64 105 71 105 80 98'),
    DARK_SKIN
  ),
  think: face(
    stroke('M35 63L54 66') + stroke('M74 61C80 54 88 54 93 60') +
      `<g fill="#fff" ${line(4)}><circle cx="46" cy="78" r="8.500"/><circle cx="82" cy="78" r="8.500"/></g>` + dot(49, 74, 4.5) + dot(85, 74, 4.5) +
      stroke('M60 98C66 95 74 94 80 97') +
      limb([['M40 124L52 114', 16], ['M50 110L66 107', 8], ['M42 112L38 96', 7]], SKIN)
  ),
  clap:
    at(43, 97, 14, hand(DARK_SKIN, '#40685f')) + at(81, 97, -14, hand(SKIN, CLOTH)) +
    stroke('M62 6V20M34 12L41 24M90 12L83 24', GOLD, 7),
  wave:
    at(62, 92, 10, hand(SKIN, CLOTH), 1.2) + stroke('M16 60C12 46 16 34 24 26M30 62C28 54 30 46 35 40', INK, 6) + stroke('M112 34C118 42 120 52 118 62', INK, 6),
  shake:
    shape('M2 58L24 50L38 86L6 98Z', CLOTH) + shape('M126 58L104 50L90 86L122 98Z', '#40685f') +
    limb([['M36 70L66 60', 24], ['M66 62L82 74', 13]], SKIN) +
    limb([['M92 70L72 64', 24], ['M70 60L50 58', 9]], DARK_SKIN) +
    limb([['M74 72L56 78', 7], ['M78 82L62 88', 7], ['M84 89L70 95', 6]], DARK_SKIN) +
    stroke('M46 34L42 24M64 30V18M82 34L86 24', GOLD, 7),
  fire:
    shape('M66 6C70 26 98 40 104 70C110 100 90 122 64 122C38 122 18 102 24 74C27 60 36 54 38 40C46 44 50 50 51 58C60 46 66 28 66 6Z', '#e2703a') +
    shape('M66 56C68 70 86 78 85 96C84 110 75 118 64 118C52 118 43 110 44 97C45 86 54 84 54 74C60 76 63 80 63 84C67 76 68 66 66 56Z', GOLD, 5) +
    `<path d="M65 94C66 101 73 103 72 110C71 115 68 117 64 117C59 117 56 114 56 109C57 102 63 101 65 94Z" fill="${CLOTH}"/>`,
  hurry:
    shape('M34 22H94C94 48 76 54 70 64C76 74 94 80 94 106H34C34 80 52 74 58 64C52 54 34 48 34 22Z', '#d9e6e2') +
    `<path d="M43 40H85C80 50 70 54 65.500 63H62.500C58 54 48 50 43 40Z" fill="${GOLD}"/><path d="M39 103C42 92 54 90 64 82C74 90 86 92 89 103Z" fill="${GOLD}"/>` +
    stroke('M64 62V84', GOLD, 4) + shape('M24 8H104V24H24ZM24 104H104V120H24Z', '#8a5a30'),
  coffee:
    stroke('M46 40C36 30 56 24 46 10M66 40C56 30 76 24 66 10M86 40C76 30 96 24 86 10', '#8a7258', 7) +
    shape('M18 52H112C112 84 98 104 82 110V118H48V110C32 104 18 84 18 52Z', CLOTH) +
    `<path d="M25 74C40 82 90 82 105 74L101 84C88 91 42 91 29 84Z" fill="${RED}"/><path d="M38 79l6-5 6 6-6 5zM59 81l6-6 6 6-6 6zM80 80l6-6 6 5-6 6z" fill="${GOLD}"/>` +
    `<ellipse cx="65" cy="52" rx="47" ry="11" fill="#b07a35" ${line()}/>`,
  heart:
    shape('M64 116C30 92 8 72 10 44C12 22 30 12 46 16C56 18 62 26 64 32C66 26 72 18 82 16C98 12 116 22 118 44C120 72 98 92 64 116Z', RED) +
    stroke('M27 46C27 36 33 31 41 31', '#f3b9a4', 8),
  crown:
    shape('M20 100L10 38L40 60L64 16L88 60L118 38L108 100Z', GOLD) + shape('M20 96H108V116H20Z', '#8a5a30') +
    `<g ${line(5)}><circle cx="10" cy="36" r="7" fill="${RED}"/><circle cx="118" cy="36" r="7" fill="${RED}"/><circle cx="64" cy="14" r="8" fill="${RED}"/></g>` +
    shape('M64 66L75 79L64 92L53 79Z', '#40685f', 5),
  party:
    shape('M12 118L40 48C58 54 76 72 82 90Z', GOLD) +
    `<path d="M33 66L63 97L49 103L27 81ZM21 95L35 109L22 114L15 111Z" fill="${RED}"/>` + stroke('M12 118L40 48C58 54 76 72 82 90Z') +
    `<ellipse cx="61" cy="69" rx="11" ry="29" transform="rotate(-45 61 69)" fill="#7d2a22" ${line()}/>` +
    stroke('M66 58C66 42 78 38 76 22', INK, 12) + stroke('M66 58C66 42 78 38 76 22', '#5f9a8b', 5.5) +
    stroke('M76 66C90 66 94 54 112 56', INK, 12) + stroke('M76 66C90 66 94 54 112 56', RED, 5.5) +
    shape('M94 18L106 14L108 27L97 30Z', GOLD, 5) + shape('M42 14L54 12L54 24L44 26Z', RED, 5) + shape('M102 78L114 80L111 92L100 89Z', '#5f9a8b', 5) + dot(92, 42, 6),
};

fs.mkdirSync(OUT, { recursive: true });
for (const [name, body] of Object.entries(PICTURES)) {
  fs.writeFileSync(new URL(`${name}.svg`, OUT), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${body}</svg>\n`);
}
console.log(`${Object.keys(PICTURES).length} emotes`);
