// Draws the emotes into client/public/assets/emotes: node scripts/draw-emotes.mjs
// Everything with a class moves in client/src/styles/social.css. The people wear their cloth like the ones in draw-faces.mjs.
import fs from 'node:fs';

const OUT = new URL('../client/public/assets/emotes/', import.meta.url);
const INK = '#140d08';
const GOLD = ['#eab43c', '#b97a1e', '#ffe08a'];
const RED = ['#c8443a', '#932a2a', '#f2a08c'];
const WHITE = ['#fffcf4', '#d3c6b2'];
const NAVY = ['#4a5a6c', '#2f3b49'];
/** Skin, its shadow, its lines. */
const SKINS = {
  light: ['#e8ba8e', '#cc9064', '#96573c'],
  wheat: ['#dba676', '#bb7c50', '#80462c'],
  tan: ['#c58c5b', '#a0673d', '#673720'],
  brown: ['#a06a45', '#7c4c2b', '#472413'],
};

// Shapes
const r = (n) => String(Math.round(n * 10) / 10).replace(/^(-?)0\./, '$1.');
const pair = (a, b) => r(a) + (r(b)[0] === '-' ? '' : ' ') + r(b);
const fill = (d, color, extra = '') => `<path d="${d}" fill="${color}"${extra && ' ' + extra}/>`;
const shape = (d, color, width = 4) => fill(d, color, `stroke="${INK}" stroke-width="${width}"`);
const line = (d, color = INK, width = 2.4, extra = '') => fill(d, 'none', `stroke="${color}" stroke-width="${width}"${extra && ' ' + extra}`);
const soft = (d, color, opacity) => fill(d, color, `opacity="${opacity}"`);
const dot = (x, y, radius, color = INK, extra = '') => `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}"${extra && ' ' + extra}/>`;
const part = (name, body) => `<g class="e-${name}">${body}</g>`;
const at = (x, y, turn, body, scale = 1) => `<g transform="translate(${x} ${y}) rotate(${turn})${scale === 1 ? '' : ` scale(${scale})`}">${body}</g>`;
const MIRROR = 'transform="matrix(-1 0 0 1 128 0)"';
const flip = (points) => points.map(([x, y]) => [128 - x, y]);
const mix = (a, b, u) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * u, p[1] + (b[i][1] - p[1]) * u]);

/** A soft curve through points. */
function curve(p, move = 'M') {
  let d = move + pair(...p[0]);
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    d += `C${pair(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6)} ${pair(c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6)} ${pair(...c)}`;
  }
  return d;
}
const between = (a, b) => curve(a) + curve([...b].reverse(), 'L') + 'Z';
/** A fold: thin at both ends, wide in the middle. */
function crease(p, w, color = INK, extra) {
  const n = p.length - 1;
  const side = (s) => p.map(([x, y], i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n, i + 1)];
    const k = (s * w * Math.sin((Math.PI * i) / n)) / 2 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [x - (b[1] - a[1]) * k, y + (b[0] - a[0]) * k];
  });
  return fill(curve(side(1)) + curve(side(-1).reverse(), 'L') + 'Z', color, extra);
}

// The cloth
const CLOTHS = {
  shemagh: { base: '#fff4ec', check: '#b51f29', shade: '#5e0f16', deep: '#5f1d1c' },
  ghutra: { base: '#fffdf7', shade: '#6f655f', deep: '#9b9085' },
};
/** Cloth between two curves. The woven checks run along it and bend with it. */
function panel(cloth, a, b, rows) {
  const c = CLOTHS[cloth];
  const checks = ['', ''];
  for (let i = 0; c.check && i < rows; i++) checks[i % 2] += curve(mix(a, b, (i + 0.5) / rows).filter((_, j) => j % 2 === 0 || j === a.length - 1));
  return fill(between(a, b), c.base, c.check && 'class="p"') +
    (c.check ? `<g class="k" fill="none" stroke="${c.check}" stroke-width="2.1" stroke-linecap="butt"><path d="${checks[0]}" stroke-dasharray="2.1 1.8"/><path d="${checks[1]}" stroke-dasharray="2.1 1.8" stroke-dashoffset="1.9"/></g>` : '');
}
// The left side from the front edge over the forehead to the hem: front edge, middle, outside edge
const TOP = [[[64, 40], [54, 44], [43, 49.5], [35.5, 58], [33, 73]], [[64, 29], [51, 31], [38.5, 35.5], [31, 46], [25.5, 61]], [[36, 30], [32, 32], [26.5, 36], [21.5, 46], [18, 60]]];
const SIDES = {
  down: [[[34, 89], [37.5, 104], [36, 120]], [[24.5, 78], [25, 98], [21, 122]], [[15.5, 77], [11, 96], [4.5, 114]]],
  back: [[[33, 88], [27, 102], [8, 119]], [[24.5, 77], [18, 93], [4, 109]], [[14.5, 74], [10, 86], [2.5, 97]]],
};
const FOLDS = {
  down: [[[[35, 38], [30.5, 54], [32, 72], [31, 94], [28, 117]], 3], [[[27, 42], [23, 58], [22, 78], [17, 98], [11, 113]], 3.2]],
  downRight: [[[[42, 38], [34, 50], [31.5, 66], [33.5, 84], [33, 106]], 2.8], [[[26, 43], [22.5, 60], [22.5, 80], [19, 96]], 3], [[[26, 90], [23, 104], [16, 118]], 2.6]],
  back: [[[[38, 38], [31.5, 54], [30, 72], [25, 90], [9, 111]], 3], [[[26, 43], [22, 60], [20, 78], [6, 100]], 3]],
};
/** One hanging side. It swings from its top, and its folds a little more. */
function side(cloth, how, right, id) {
  const [IN, MID, OUT] = TOP.map((top, i) => [...top, ...SIDES[how][i]]);
  const c = CLOTHS[cloth], m = right ? flip : (p) => p;
  const woven = panel(cloth, MID, OUT, 6) + panel(cloth, IN, MID, 5) + soft(between(MID, OUT), c.shade, 0.13);
  const hem = curve(m([IN.at(-1), MID.at(-1), OUT.at(-1)]));
  return part(right ? 'right' : 'left',
    (right ? (id ? `<use href="#${id}" ${MIRROR}/>` : `<g ${MIRROR}>${woven}</g>`) + soft(between(m(IN), m(OUT)), c.shade, 0.14) : `<g${id ? ` id="${id}"` : ''}>${woven}</g>`) +
      part('fold',
        FOLDS[right && how === 'down' ? 'downRight' : how].map(([p, w]) => crease(m(p.map(([x, y]) => [x - 2, y])), w * 2.6, c.shade, 'opacity=".24"') + crease(m(p), w)).join('') +
          (c.check ? '' : line(curve(m(mix(IN, OUT, 0.2).slice(2, 7))) + curve(m(mix(IN, OUT, 0.88).slice(3, 7))), c.shade, 1.2, 'opacity=".45"'))) +
      line(curve(m(IN)), INK, 3.2) + line(curve(m(OUT)) + hem, INK, 4));
}
/** The top of the cloth, the ironed fold over the forehead and the two cords that hold it. */
function crown(cloth, id) {
  const c = CLOTHS[cloth];
  const dome = [[31.5, 34], [31.5, 20], [41, 9.5], [52, 5.4], [64, 4.4]], middle = [[64, 34], [64, 26], [64, 18], [64, 11], [64, 4.4]];
  const cords = 'M33 27.500Q64 16.500 95 27.500M32 35Q64 23.500 96 35';
  return `<g id="${id}-top">${panel(cloth, dome, middle, 7)}</g><use href="#${id}-top" ${MIRROR}/>` + soft('M64 4C84 4 98 14 96 33H80C82 20 74 9 64 4Z', c.shade, 0.2) +
    line(curve([...dome, ...flip(dome).reverse().slice(1)]), INK, 4) +
    fill('M64 38V28H75C71 33 70 37 70.500 40Z', c.shade, 'opacity=".32"') + fill('M64 38V29H60.500C61 33 61 36 60 39Z', '#fff', 'opacity=".5"') +
    crease([[64, 41], [64.8, 36], [64.5, 32], [64, 26]], 3.2) + crease([[49, 48.5], [52, 42], [51.5, 36], [47, 30]], 1.8) + crease([[80, 49], [76, 42], [77.500, 36], [81, 30]], 1.8) +
    line(cords, INK, 8.4) + line(cords, '#2f2722', 4.2) + line('M36 24.800Q64 15 91 24.500M35 32.500Q64 22 92 32', '#94877b', 1.4, 'stroke-dasharray="2 1.700"');
}
/** Head and shoulders, cut like a sticker. `front` lies over the cloth. */
function person({ cloth, skin, right = 'down', features, front = '', name }) {
  const [a, b, l] = SKINS[skin];
  const neck = 'M50 96V113C55 120 73 120 78 113V96Z';
  const face = 'M64 34C86 34 96 46 96 66C96 78 92.500 86 90 92C85.500 103.500 74.500 109 64 109C53.500 109 42.500 103.500 38 92C35.500 86 32 78 32 66C32 46 42 34 64 34Z';
  return part('body', shape('M23 121C28 114 42 110 50 107H78C86 110 100 114 105 121Q64 131 23 121Z', WHITE[0]) + soft('M80 108C90 111 100 115 104 121Q94 124 82 125Z', WHITE[1], 0.9)) +
    part('head',
      fill(`M34 50H94L${right === 'back' ? '97 90L86 106' : '106 115'}L88 118H40L22 115Z`, CLOTHS[cloth].deep) +
        shape(neck, b, 3) + shape('M46 107C52 115 76 115 82 107L83.500 116C76 124 52 124 44.500 116Z', WHITE[0], 3) + line('M64 114V121', INK, 2) +
        shape(face, a, 3.4) + soft('M94 58C96 78 89 88 86 95C82 103 73 107.500 66 107.500C79 100 82 90 83 80C84 70 88 62 94 58Z', b, 0.6) +
        soft('M31.500 66C33 53 47 47 64 43C81 47 95 53 96.500 66C88 55.500 77 51.500 64 48.500C51 51.500 40 55.500 31.500 66Z', b, 0.85) +
        `<g transform="translate(-4.480 -5.250) scale(1.070)">${part('face', features({ a, b, l }))}</g>` + side(cloth, right, true, right === 'down' && name) + side(cloth, 'down', false, name) + crown(cloth, name)) + front;
}

// Faces
const HAIR = '#231a16';
const nose = ({ b, l }, y = 0) => soft(`M65 ${64 + y}C66 73 71 78 70 82Q68 85 64 84C66 77 65.500 71 65 ${64 + y}Z`, b, 0.75) + line(`M58 ${79 + y}Q56.500 83 60 83Q64 86 68 83Q71.500 83 70 ${79 + y}`, l, 2.2);
const brow = (d, color = HAIR, width = 4.6) => line(d, color, width);
const blush = `<g fill="#d0503c" opacity=".3"><ellipse cx="44" cy="83" rx="6.500" ry="4.500"/><ellipse cx="84" cy="83" rx="6.500" ry="4.500"/></g>`;
const drop = (x, y, turn = 0, scale = 1) => at(x, y, turn, shape('M0 -9C5 -2 7 2 7 5.500A7 7 0 0 1 -7 5.500C-7 2 -5 -2 0 -9Z', '#8fc9de', 2.8) + line('M-3 5.500Q-3 1.500 -1 -1', '#e8f8ff', 2), scale);
const moustache = (y = 86, color = HAIR) => fill(`M64 ${y - 1}C58 ${y - 4} 51 ${y - 1} 46.500 ${y + 5.5}C52 ${y + 6} 59 ${y + 5} 64 ${y + 3.6}C69 ${y + 5} 76 ${y + 6} 81.500 ${y + 5.5}C77 ${y - 1} 70 ${y - 4} 64 ${y - 1}Z`, color);
/** A trimmed beard along the jaw. */
const beard = (color, low = 111) =>
  fill(`M34.500 68C35.500 78 38 86 40 91C44 ${low - 6} 54 ${low} 64 ${low}C74 ${low} 84 ${low - 6} 88 91C90 86 92.500 78 93.500 68L90 70C89 79 85 84 80 86.500C75 83 69 83 64 85C59 83 53 83 48 86.500C43 84 39 79 38 70Z`, color, `stroke="${INK}" stroke-width="1.800"`);
/** White eyes; `look` moves the pupils. */
const eyes = ({ l }, { h = 8, w = 9, y = 69, look = [0, 0], pupil = 4.6 } = {}) =>
  [50.5, 77.5].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="#fffaf2" stroke="${INK}" stroke-width="3"/>`).join('') +
  part('eyes', [50.5, 77.5].map((x) => dot(x + look[0], y + look[1], pupil, '#2a1710') + dot(r(x + look[0] - 1.6), r(y + look[1] - 1.7), 1.6, '#fff')).join('')) +
  line([50.5, 77.5].map((x) => `M${x - 5} ${y + h + 3.4}Q${x} ${y + h + 5} ${x + 5} ${y + h + 3.4}`).join(''), l, 1.4, 'opacity=".7"');

const laugh = (skin) =>
  blush + nose(skin, -2) + part('brows', brow('M43 57.500Q50 50.500 58.500 55.500M69.500 55.500Q78 50.500 85 57.500')) + line('M41.500 71Q50 58.500 58.500 71M69.500 71Q78 58.500 86.500 71', INK, 4.4) +
  part('jaw', fill('M54 101H74C74 109 70 112.500 64 112.500C58 112.500 54 109 54 101Z', HAIR) +
    shape('M44.500 86C56 90 72 90 83.500 86C84 99 75 106 64 106C53 106 44 99 44.500 86Z', '#701f1c', 3.4) + fill('M48 88.600C58 91 70 91 80 88.600L79 93.500C70 95.500 58 95.500 49 93.500Z', '#fff') + fill('M53 101.500C58 95.500 70 95.500 75 101.500C68 105 60 105 53 101.500Z', '#e2806c')) +
  moustache(80.5);
const wow = (skin) =>
  blush + nose(skin, -2) + part('brows', brow('M43 55.500Q50 48 58.500 53M69.500 53Q78 48 85 55.500')) +
  eyes(skin, { h: 10.5, w: 10, y: 69, pupil: 4 }) + part('jaw', shape('M64 86.500C72 86.500 75 91.500 75 96.500C75 102 70.500 105.500 64 105.500C57.500 105.500 53 102 53 96.500C53 91.500 56 86.500 64 86.500Z', '#701f1c', 3.4) + fill('M57 101C60 96.500 68 96.500 71 101C67 103.800 61 103.800 57 101Z', '#e2806c'));
const sad = (skin) =>
  nose(skin, 1) + part('brows', brow('M41 60Q47 54 58 52M70 52Q81 54 87 60')) + eyes(skin, { h: 9, w: 9.5, y: 71, look: [0, 1.5], pupil: 6.4 }) +
  line('M52 77.500Q56 77 57.500 74M79 77.500Q83 77 84.500 74', '#8fc9de', 2.4) + fill('M38 70V58H61V66Q49 62 40 71ZM90 70V58H67V66Q79 62 88 71Z', skin.a) + line('M40 69.500Q49 61.500 60.500 65M88 69.500Q79 61.500 67.500 65', INK, 3) +
  part('jaw', line('M53 101Q64 90 75 101', INK, 4) + line('M60 105.500Q64 103.500 68 105.500', skin.l, 1.8)) + moustache(86.5);
const angry = (skin) =>
  blush + blush + line('M40 88Q44 92 49 89M88 88Q84 92 79 89', skin.l, 1.8) + nose(skin, -1) + eyes(skin, { h: 6.8, w: 9, y: 69.5, look: [3, 0.5], pupil: 5 }) +
  fill('M38.500 66Q50 60.500 61 67V61H38.500ZM67 67Q78 60.500 89.500 66V61H67Z', skin.a) + line('M40.500 67Q50 62 60.500 67.500M67.500 67.500Q78 62 87.500 67', INK, 3) +
  part('brows', brow('M41 58Q50 56 59.500 61M69 59Q76 50.500 86 53.500', HAIR, 4.8)) + part('jaw', line('M53 98.500Q59 92.500 64.500 96Q70 99.500 76 93', INK, 4)) + moustache(86.5) + fill('M58.500 104Q64 101.500 69.500 104Q69 111.500 64 111.500Q59 111.500 58.500 104Z', HAIR);
const think = (skin) =>
  beard('#a39a90', 112) + nose(skin, -1) + eyes(skin, { h: 7.5, w: 8.5, y: 69, look: [2.6, -3], pupil: 4.6 }) + part('brows', brow('M42 58.500Q50 55.500 59 59', '#8b8279', 5) + brow('M69 55Q77 48 85.500 54', '#8b8279', 5)) +
  moustache(85, '#b5aca2') + line('M57 94.500Q65 97.500 73 92.500', INK, 3.2);

// Hands
/** Joined fingers with one outline, light from the upper left. */
const limb = (parts, [a, b]) =>
  parts.map(([d, w]) => line(d, INK, w + 7.4)).join('') + parts.map(([d, w]) => line(d, b, w)).join('') + `<g transform="translate(-1 -.6)">${parts.map(([d, w]) => line(d, a, r(w - 2.2))).join('')}</g>`;
/** The end of a ثوب sleeve, wrist at 0 0, arm going down. */
const sleeve = ([a, b]) =>
  shape('M-19 5C-8 9 8 9 19 5L23 32C8 38 -8 38 -23 32Z', a) + soft('M8 8L19 5.500L22 32C18 34 13 35 9 35.500C12 26 11 16 8 8Z', b, 0.9) + line('M-20.500 14C-8 18 8 18 20.500 14', INK, 1.8) + dot(-12, 11.5, 1.6, b, `stroke="${INK}" stroke-width="1"`) + crease([[-15, 17], [-8, 20], [2, 20]], 1.8) + crease([[17, 18], [10, 25], [0, 27]], 2);
/** An open palm pointing up. */
const palm = (skin, cloth) =>
  limb([['M-1 8V-10', 23], ['M-13 -18L-16.500 -39', 7.5], ['M-5 -21L-6.500 -48', 8], ['M4 -21L4.500 -47', 8], ['M12.500 -17L15 -38', 7.5], ['M9 -2Q21 -8 28 -21', 8.5], ['M-7 -14H7', 19]], skin) +
  line('M-13 -15Q-2 -19 8 -11M-11 -8Q0 -10 5 2M13 -13Q6 -8 8 3', skin[2], 1.8, 'opacity=".75"') + sleeve(cloth);
const BURST = (d, name = 'burst') => part(name, line(d, INK, 8.4) + line(d, GOLD[0], 4.4));

const PEOPLE = {
  laugh: { cloth: 'shemagh', skin: 'wheat', features: laugh, front: part('tears', drop(26, 84, 28) + drop(102, 84, -28)) },
  wow: { cloth: 'ghutra', skin: 'light', features: wow },
  sad: { cloth: 'shemagh', skin: 'tan', features: sad, front: part('tears', drop(83, 88)) },
  angry: { cloth: 'shemagh', skin: 'wheat', right: 'back', features: angry },
  think: {
    cloth: 'ghutra', skin: 'brown', features: think,
    front: part('hand', limb([['M49 119L56 109', 14], ['M52 105L45.500 92.500', 6.5], ['M60 103L74 102', 6.5], ['M61 109L74 109', 6.5], ['M61 115L71 115.500', 6]], SKINS.brown) + shape('M36.500 114Q46 116 57 122.500L55 126Q42 127 32 124Z', WHITE[0], 3.4)),
  },
};

const SADU = (x, y, turn, n, scale = 1) => at(x, y, turn, Array.from({ length: n }, (_, i) => `<path d="M${i * 9} 0l4.500-5 4.500 5-4.500 5z"/>`).join(''), scale);

const PICTURES = {
  clap:
    BURST('M64 5V15M42 8L47 17M86 8L81 17') + part('left', at(45, 88, 13, palm(SKINS.brown, NAVY))) + part('right', at(81, 89, -13, palm(SKINS.wheat, WHITE))),
  wave:
    part('lines', line('M17 60C13 47 17 34 25 26M31 60C29 52 31 44 36 38M113 32C119 41 121 51 118 62', INK, 5)) + part('hand', at(61, 85, 8, palm(SKINS.wheat, WHITE), 1.1)),
  shake:
    BURST('M64 14V27M44 19L50 30M84 19L78 30') +
    part('hands', at(6.5, 7, 0,
      at(33, 79, 76, sleeve(WHITE), 0.88) + at(95, 77, -76, sleeve(NAVY), 0.88) +
        limb([['M32 78L62 72', 23]], SKINS.wheat) + limb([['M96 76L78 69', 23], ['M76 61L53 63', 8], ['M76 69L49 72', 8.5], ['M77 77L52 81', 8], ['M80 85L58 89', 7]], SKINS.brown) +
        limb([['M44 65Q52 52 68 51', 9]], SKINS.wheat) + line('M88 64Q92 71 89 80', SKINS.brown[2], 1.8, 'opacity=".7"'), 0.9)),
  fire:
    part('sparks', [[30, 34, 3.4], [97, 26, 4], [104, 48, 2.6], [22, 54, 2.4]].map(([x, y, s]) => dot(x, y, s, GOLD[0], `stroke="${INK}" stroke-width="2"`)).join('')) +
    part('flame', shape('M66 5C69 25 97 38 101 69C104 97 88 113 64 113C40 113 23 97 28 72C31 58 40 53 42 39C49 43 53 49 54 57C62 46 67 27 66 5Z', '#dd5a2c') + soft('M66 9C70 28 97 42 99 70C101 95 86 111 68 111C86 100 92 84 84 66C78 52 66 42 66 9Z', '#93261f', 0.5) +
      part('middle', fill('M66 40C68 57 88 66 87 87C86 103 76 111 64 111C51 111 41 103 42 88C43 76 53 73 53 62C60 64 63 69 63 74C67 65 68 53 66 40Z', '#f19a32')) +
      part('core', fill('M65 74C66 84 77 87 76 98C75 107 70 111 64 111C57 111 52 107 52 98C53 89 62 86 65 74Z', '#ffe9a6'))) +
    at(64, 113, 9, shape('M-42 -6H40Q46 0 40 6H-42Z', '#7a4a2a', 3.6) + `<ellipse cx="-42" rx="4" ry="6" fill="#d9a66c" stroke="${INK}" stroke-width="3"/>` + line('M-28 -1H-8M4 2H26', '#4c2a16', 1.8)) +
    at(64, 113, -9, shape('M42 -6H-40Q-46 0 -40 6H42Z', '#8d5833', 3.6) + `<ellipse cx="42" rx="4" ry="6" fill="#e4b57d" stroke="${INK}" stroke-width="3"/>` + line('M28 -1H6M-6 2H-28', '#5a3219', 1.8)),
  hurry: part('glass',
    shape('M32 20H96C96 48 77 54 71 64C77 74 96 80 96 108H32C32 80 51 74 57 64C51 54 32 48 32 20Z', '#d5e6e2') +
      part('sand-top', fill('M39.500 38H88.500C84 51 70 55 66 63H62C58 55 44 51 39.500 38Z', GOLD[0]) + soft('M74 38H88.500C84 51 70 55 66 63C70 54 75 48 74 38Z', GOLD[1], 0.6)) +
      part('stream', line('M64 62V92', GOLD[1], 3)) + part('sand-low', fill('M36 106C39 94 53 92 64 83C75 92 89 94 92 106Z', GOLD[0]) + soft('M64 83C75 92 89 94 92 106H72C74 98 70 90 64 83Z', GOLD[1], 0.6)) +
      line('M41 28C42 40 48 46 54 51M42 98C43 90 48 85 53 81', '#fff', 3.4, 'opacity=".85"') + line('M32 20C32 48 51 54 57 64C51 74 32 80 32 108M96 20C96 48 77 54 71 64C77 74 96 80 96 108') +
      [7, 105].map((y) => shape(`M25 ${y}H103Q107 ${y + 8} 103 ${y + 16}H25Q21 ${y + 8} 25 ${y}Z`, '#8f5a33') + fill(`M27 ${y + 2.500}H101V${y + 6}H27Z`, '#bd8351') + soft(`M80 ${y + 2}H102Q105 ${y + 8} 102 ${y + 14}H80Z`, '#4c2a16', 0.45)).join('')),
  coffee:
    part('steam', line('M13 71C7 64 18 59 12 51M25 68C20 62 30 57 24 48', INK, 6.6) + line('M13 71C7 64 18 59 12 51M25 68C20 62 30 57 24 48', '#fff6e2', 3)) +
    part('stream', line('M41 47C35 56 33 70 33 88', INK, 7) + line('M41 47C35 56 33 70 33 88', '#b0742f', 3.4)) +
    part('dallah', at(82, 66, -9,
      line('M15 -18C38 -24 42 6 17 27', INK, 11) + line('M15 -18C38 -24 42 6 17 27', GOLD[1], 4.6) +
        shape('M-8 8C-22 8 -28 -4 -31 -15C-34 -22 -40 -25 -47 -24C-42 -36 -26 -38 -18 -28C-14 -22 -13 -20 -9 -19Z', GOLD[0], 3.6) +
        shape('M-13 -18H15C11 -10 9 -5 11 0C20 7 27 18 25 29C23 37 18 40 19 46H-18C-17 40 -22 37 -24 29C-26 18 -19 7 -9 0C-7 -5 -9 -10 -13 -18Z', GOLD[0]) +
        soft('M4 -17H12.500C9 -10 7 -5 9 0C18 7 25 18 23 29C21 36 16.500 40 17 44H4C13 36 14 20 6 6C2 0 3 -8 4 -17Z', GOLD[1], 0.75) + line('M-14 13C-19 20 -19 26 -17 31M-28 -28C-24 -28 -22 -24 -20 -19', GOLD[2], 3.4) +
        shape('M-15 -18C-14 -29 -6 -35 1 -41C8 -35 16 -29 17 -18Z', GOLD[0], 3.6) + soft('M3 -38C9 -33 14 -28 15 -20H5C8 -26 7 -33 3 -38Z', GOLD[1], 0.75) + shape('M1 -56C5 -52 5 -47 1 -41C-3 -47 -3 -52 1 -56Z', GOLD[0], 3) +
        line('M-9 0H11M-24 27C-8 32 10 32 25 27', INK, 2) + line('M-17 -18H19', INK, 4.6))) +
    part('cup', shape('M10 85H54C54 103 47 112 42 115V121H22V115C17 112 10 103 10 85Z', WHITE[0]) + soft('M42 86H53C53 103 46 111 41 114V120H33C42 110 43 98 42 86Z', WHITE[1], 0.9) +
      fill('M12.500 95C24 99 40 99 51.500 95L49 104C39 107 25 107 15 104Z', RED[0]) + `<path d="M20 101l4.500-4.500 4.500 5-4.500 3.500zM30 102l4.500-4 4.500 3.500-4.500 4zM40 101l4-4 3.500 3-3.500 4z" fill="${GOLD[2]}"/>` + `<ellipse cx="32" cy="85" rx="22" ry="6" fill="#a8692a" stroke="${INK}" stroke-width="4"/>` + line('M20 84Q26 81.500 33 82', '#e0a55c', 2)),
  heart: part('heart',
    shape('M64 118C30 94 7 73 9 44C11 21 30 10 46 14C56 17 62 25 64 31C66 25 72 17 82 14C98 10 117 21 119 44C121 73 98 94 64 118Z', RED[0], 4.4) +
      soft('M98 17C114 23 118 36 117 46C116 72 95 92 64 115C60 112 56 109 52 106C82 96 104 72 104 44C104 32 102 24 98 17Z', RED[1], 0.65) + line('M24 50C22 36 30 27 42 27', RED[2], 7) + dot(26, 61, 3.6, RED[2])),
  crown: part('crown',
    shape('M24 44Q64 30 104 44V70H24Z', RED[1], 3.6) + shape('M20 98L9 40L39 62L64 18L89 62L119 40L108 98Q64 110 20 98Z', GOLD[0]) +
      soft('M64 22L88 65L115.500 45L106 97Q92 101 78 102.500C84 82 78 52 64 22Z', GOLD[1], 0.55) + line('M16 52L23 90M58 38L43 66', GOLD[2], 3.4) +
      shape('M19 96Q64 109 109 96L108 113Q64 126 20 113Z', GOLD[0]) + soft('M80 102.500Q96 101 107 98L106 112Q94 116 80 117.500Z', GOLD[1], 0.7) +
      [[36, 109], [64, 112.5], [92, 109]].map(([x, y], i) => dot(x, y, 4.6, i === 1 ? '#3d8578' : RED[0], `stroke="${INK}" stroke-width="2.600"`) + dot(x - 1.4, y - 1.4, 1.3, '#fff')).join('') +
      shape('M64 64L75 78L64 92L53 78Z', '#3d8578', 3.4) + fill('M64 68L56.500 78L64 78Z', '#8fc4b5') +
      [[9, 37, 6.5], [119, 37, 6.5], [64, 14, 8]].map(([x, y, s]) => dot(x, y, s, RED[0], `stroke="${INK}" stroke-width="3.600"`) + dot(x - 2, y - 2.200, 1.8, '#fff')).join('')) +
    part('glint', `<path d="M96 14Q98 22 106 24Q98 26 96 34Q94 26 86 24Q94 22 96 14ZM28 18Q29.500 23 35 24.500Q29.500 26 28 31Q26.500 26 21 24.500Q26.500 23 28 18Z" fill="#fff6d8" stroke="${INK}" stroke-width="2.400"/>`),
  party:
    part('paper',
      line('M62 60C62 44 76 40 74 20', INK, 11) + line('M62 60C62 44 76 40 74 20', '#5f9a8b', 5.4) + line('M74 68C90 68 94 54 114 58', INK, 11) + line('M74 68C90 68 94 54 114 58', RED[0], 5.4) +
        shape('M96 14L108 11L110 24L99 27Z', GOLD[0], 3.4) + shape('M42 14L54 11L55 23L45 26Z', RED[0], 3.4) + shape('M102 80L114 82L111 94L100 91Z', '#5f9a8b', 3.4) + dot(93, 41, 4.6, '#fff6e2', `stroke="${INK}" stroke-width="3"`) + dot(31, 34, 4, GOLD[0], `stroke="${INK}" stroke-width="3"`)) +
    part('cone', shape('M9 120L38 47C58 52 77 71 83 91Z', GOLD[0]) + fill('M31 65L64 98L50 104L25.500 79.500ZM20 93L36 109L25 113.500L14.500 106.500Z', RED[0]) + soft('M9 120L62 70C73 77 80 84 83 91Z', '#5e1a16', 0.28) +
      `<g fill="#fff3d6">${SADU(31, 75, 45, 3, 0.95)}</g>` + line('M31 65L64 98M25.500 79.500L50 104M20 93L36 109', INK, 1.8) + line('M9 120L38 47C58 52 77 71 83 91Z', INK, 4) +
      `<ellipse cx="60.500" cy="69" rx="10" ry="30" transform="rotate(-45 60.500 69)" fill="#701f1c" stroke="${INK}" stroke-width="4"/>`),
};
for (const [name, look] of Object.entries(PEOPLE)) PICTURES[name] = person({ ...look, name });

// In a small picture the checks melt into a calm red
const SMALL = '<style>@media(max-width:64px){.k{opacity:.3}.p{fill:#d3706b}}</style>';
fs.mkdirSync(OUT, { recursive: true });
for (const [name, body] of Object.entries(PICTURES)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" class="e-${name}" stroke-linejoin="round" stroke-linecap="round">${body.includes('class="k"') ? SMALL : ''}${body}</svg>\n`;
  fs.writeFileSync(new URL(`${name}.svg`, OUT), svg.replace(/(\.\d)00\b/g, '$1'));
}
console.log(`${Object.keys(PICTURES).length} emotes`);
