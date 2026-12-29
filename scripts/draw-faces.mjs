// Draws a face for every computer player into client/public/assets/faces: node scripts/draw-faces.mjs
// (build the engine first). Everybody is our own invention: never draw a real or famous person.
import fs from 'node:fs';
import { CHARACTERS } from '../packages/engine/dist/characters.js';
import { man, woman } from './people-kit.mjs';

const OUT = new URL('../client/public/assets/faces/', import.meta.url);

/** wear[/left side[/right side]] colour skin head nose brow eye mouth beard hair turn tilt */
const MEN = {
  // 1: young, and new to the game
  rayan: ['curls teal wheat young small soft open grin none black 1 -2', { top: 'hoodie' }],
  salloum: ['taqiyah white fair round round thin smile smile none brown -1 3'],
  nawaf: ['shemagh/down/up white tan slim straight strong calm side stubble black 2 2'],
  hammoudi: ['crop wine brown wide broad raised open grin none black -2 3', { top: 'hoodie' }],
  azzouz: ['ghutra/down white light wide small arched calm smile thin black 1 -2'],
  fayyoud: ['part navy fair oval long straight narrow side trim brown -2 -2', { collar: 'fold' }],
  'little-badr': ['taqiyah white wheat kid small thin big grin none black 0 4', { small: 1 }],
  'abu-shabab': ['shemagh/up white tan oval straight strong smile laugh trim black 0 -3'],
  'the-guest': ['ghutra/down/back white wheat long high soft open smile goatee black -2 2'],
  sleepy: ['wavy grey light heavy broad low closed calm stubble black 1 5', { top: 'hoodie' }],
  'in-a-hurry': ['shemagh/back white brown slim long raised big oh none black 2 -5'],
  daydreamer: ['ghutra/up/down white fair sharp high worry open side none brown 2 -3', { glasses: 2, gaze: [1.2, -1.6], nod: -1 }],
  'first-timer': ['ghutra/down white tan young small worry big uneasy none black -1 2', { askew: 7, set: 1 }],
  mishal: ['shemagh/down white light square wide soft calm smile moustache black 1 -1'],
  turki: ['cap cream brown young straight strong calm grin stubble black -2 -3', { hat: 'teal', top: 'hoodie' }],
  yazeed: ['ghutra/long white deep oval wide soft calm smile none black 2 -2'],
  waleed: ['fade cream tan block wide straight calm smile thick black -2 2'],
  zayoud: ['curls sand deep slim broad raised smile grin goatee black 2 3', { glasses: 1, collar: 'fold' }],
  // 2: friends and neighbours
  'abu-rayan': ['shemagh/down/back white light oval straight soft calm smile short black -1 2'],
  'abu-yazan': ['short white wheat round round straight smile grin trim black 2 -2'],
  'abu-sanad': ['ghutra/down white tan square long bushy calm calm thick black 1 1'],
  'abu-tala': ['thin cream fair heavy broad soft open smile moustache brown -2 3'],
  'bu-ali': ['ghutra/cross/down white brown round wide soft smile smile short black 2 -2'],
  'bu-jasim': ['taqiyah grey wheat wide broad low calm side full mixed 1 2'],
  majed: ['shemagh/long/back white fair long long straight calm calm chin black 2 0'],
  sami: ['wavy olive light oval high arched calm grin none brown -2 -3', { collar: 'fold' }],
  hani: ['shemagh/up/down white brown heavy broad bushy open laugh thick black 1 3'],
  talal: ['ghutra/back white light young straight soft narrow smile stubble black -2 -1'],
  ziyad: ['fade wine tan sharp small strong calm side short black 2 2', { collar: 'fold' }],
  raed: ['short navy fair sharp long strong narrow calm trim black 1 -2', { collar: 'fold' }],
  ammar: ['buzz sand deep block wide straight open smile full black -1 2'],
  mazen: ['part white wheat long high soft calm smile goatee brown 2 -2', { glasses: 2 }],
  ayman: ['ghutra/down/up white fair wide round raised smile grin moustache brown 1 3'],
  basem: ['ghutra/long white tan round small soft smile laugh none black -2 -3'],
  rakan: ['shemagh/back white light block straight low calm side full black 2 1'],
  muhannad: ['curls black wheat square high strong narrow side thin black -2 -2', { collar: 'fold', nod: -1 }],
  'tea-guy': ['plain brown tan slim round raised smile grin moustache mixed 1 3', { hat: 'cream', top: 'apron' }],
  'coffee-guy': ['ghutra/down/up white deep oval broad soft calm smile goatee mixed 2 -2', { top: 'apron' }],
  'abu-kashta': ['shemagh/down white tan oval high bushy smile calm none black -1 -2', { veil: 1, farwa: 'brown' }],
  'the-neighbour': ['crop grey light wide long soft smile smile moustache grey -1 2', { glasses: 1 }],
  'neighbourhood-kid': ['cap navy brown kid round raised wink grin none black 1 -4', { hat: 'red', top: 'hoodie', small: 1 }],
  saqr: ['ghutra/back/long white wheat slim long straight narrow calm trim black -3 0'],
  hattan: ['shemagh/cross/down white deep young straight arched open smile stubble black 2 2'],
  // 3: fathers, uncles and people of a trade
  'abu-fahad': ['shemagh/down white wheat oval straight strong calm smile goatee black -1 0', { set: 1 }],
  'abu-khalid': ['ghutra/down white light square wide bushy calm smile thick mixed 2 0'],
  'abu-saad': ['ghutra/down/cross white fair heavy broad straight smile smile trim mixed -1 -2'],
  'abu-nasser': ['shemagh/down/back white brown round broad soft calm grin short mixed 2 -2', { set: 1 }],
  'abu-rashid': ['shemagh/down white tan heavy long low old calm moustache grey 1 1', { nod: 1 }],
  'abu-mishari': ['ghutra/long white wheat long high arched calm side goatee mixed -2 -1'],
  'abu-omar': ['shemagh/down white light long straight soft calm smile long black 1 0', { agal: 'none' }],
  'abu-tariq': ['thin grey brown block wide bushy narrow side thick mixed -2 2'],
  'abu-zaid': ['ghutra/up/down white tan wide round soft smile laugh moustache mixed 1 -3'],
  'abu-naif': ['shemagh/up/down white fair square high strong open smile trim black -2 2'],
  'bu-hamad': ['ghutra/down white deep heavy broad low calm grin full mixed 2 0', { set: 1 }],
  'bu-nasser': ['taqiyah cream light slim long soft old smile goatee grey -1 2', { glasses: 2 }],
  'uncle-salem': ['ghutra/down white brown long long bushy old smile full grey 1 -1'],
  'uncle-saleh': ['shemagh/down white wheat round round bushy old laugh long white -1 2', { agal: 'none', set: 1 }],
  'uncle-hamad': ['taqiyah grey tan square broad bushy old calm short white 2 0'],
  'uncle-eid': ['shemagh/up white light wide wide raised smile grin thick grey -2 3'],
  faris: ['shemagh/long white light slim high arched calm side chin black 3 0', { nod: -1.5 }],
  saif: ['ghutra/back white wheat block straight straight calm calm thick black -2 1'],
  ghanim: ['plain olive deep oval wide soft smile smile short black 1 -2', { hat: 'grey' }],
  mubarak: ['shemagh/down white deep square broad strong open grin goatee black -2 2'],
  jaber: ['crop brown wheat long long straight narrow calm full brown 2 -1'],
  adel: ['ghutra/down/back white light oval small soft calm smile moustache brown -2 2', { glasses: 1 }],
  kareem: ['curls white tan round wide arched smile laugh full brown 1 2'],
  hatem: ['ghutra/long/back white brown slim high soft calm smile stubble black 3 -2'],
  nader: ['wavy navy fair sharp long low narrow side goatee black -2 2'],
  bandar: ['shemagh/back white tan wide broad raised calm smile thin black 1 -2'],
  'the-captain': ['cap wine brown oval straight strong open smile trim black 2 2', { hat: 'navy', with: 'whistle' }],
  'the-engineer': ['helmet cream light square high straight calm smile stubble brown -1 -2', { glasses: 1, collar: 'fold', with: 'pen' }],
  'the-teacher': ['ghutra/down/back white wheat long round raised calm calm moustache grey -2 0', { glasses: 2, with: 'pen', set: 1 }],
  'the-sailor': ['plain sand deep sharp wide bushy narrow smile full grey 2 -3', { hat: 'navy', collar: 'fold' }],
  'cafe-owner': ['short cream fair round broad soft smile grin thick brown -1 3', { top: 'apron' }],
  'night-owl': ['buzz navy light slim long low sly side stubble black 2 3', { top: 'hoodie', bg: '#66708f' }],
  'abu-dihka': ['shemagh/down white light round round raised smile laugh full mixed 1 -3'],
  // 4: experts
  'abu-sultan': ['shemagh/down white brown block high strong narrow calm full mixed -2 0', { bisht: 'camel' }],
  'abu-miteb': ['ghutra/down white tan oval long straight calm smile short mixed 1 1', { set: 1 }],
  'abu-bandar': ['shemagh/back/down white light sharp straight arched calm side goatee mixed 2 -1'],
  'abu-ghazi': ['ghutra/cross/down white deep block wide bushy narrow grin thick mixed -1 2'],
  'abu-saqr': ['ghutra/down/back white brown slim high strong calm side trim black -2 -1'],
  'abu-theeb': ['shemagh/cross/down white tan square long low narrow side full mixed 2 0', { farwa: 'camel' }],
  'uncle-nasser': ['ghutra/down white light heavy broad bushy old smile thick white -1 2'],
  'uncle-mubarak': ['shemagh/down white brown oval wide soft old calm short white 1 0', { glasses: 1 }],
  'uncle-rashid': ['taqiyah white wheat long high bushy old smile long grey -2 0', { farwa: 'brown' }],
  'the-falcon': ['ghutra/back white wheat sharp high arched narrow calm chin black -3 0', { set: 1, nod: -1 }],
  'the-wolf': ['shemagh/down/cross white fair slim long low narrow side stubble grey 2 -1', { iris: '#b98330' }],
  'the-hawk': ['shemagh/long white deep sharp long strong narrow calm trim black 3 1', { set: 1 }],
  'the-fox': ['ghutra/up/down white light sharp long raised sly side goatee brown -2 3', { nod: 1 }],
  'the-expert': ['shemagh/down/back white wheat wide round raised wink grin trim mixed 1 -2'],
  'the-quiet-one': ['ghutra/long white tan young small soft narrow calm full brown -1 0', { nod: 1.5 }],
  'the-counter': ['part grey brown slim straight low narrow calm moustache black 2 0', { glasses: 1, nod: 1 }],
  'card-counter': ['taqiyah olive fair square small raised calm side chin mixed -2 2', { glasses: 2 }],
  'the-skipper': ['ghutra/up/long white deep heavy broad bushy old side full white 1 -2'],
  'the-sharpshooter': ['shemagh/down white brown block straight strong wink calm none black 2 2', { veil: 1, set: 1 }],
  'the-veteran': ['ghutra/cross/down white tan long wide bushy old smile full white 2 -1'],
  'the-maestro': ['wavy black light long high arched calm smile chin grey -2 -3', { glasses: 2, collar: 'fold' }],
  'hokm-master': ['shemagh/back/down white tan round broad strong calm side short grey -1 1', { set: 1 }],
  'sun-master': ['ghutra/down white wheat oval straight soft smile grin short brown 1 -2', { bg: '#e0b653' }],
  // 5: legends. Gold عقال and بشت belong here
  'sheikh-of-baloot': ['ghutra/long white light long high bushy old calm long white 0 0', { agal: 'gold', bisht: 'brown' }],
  'the-legend': ['ghutra/back white deep square wide bushy old smile full grey 2 -1', { agal: 'gold', bisht: 'black' }],
  'the-mastermind': ['shemagh/long white brown block long arched sly calm goatee grey -2 2'],
  'the-colonel': ['beret olive tan block straight strong calm calm thick grey 1 0', { collar: 'fold' }],
  'the-general': ['shemagh/down white wheat heavy wide bushy narrow calm thick white -1 0', { bisht: 'black', set: 1 }],
  'the-emperor': ['ghutra/down white brown round broad arched calm side full mixed 1 0', { agal: 'gold', bisht: 'maroon', nod: -1 }],
  'the-boss': ['shemagh/back/long white deep heavy broad raised calm side thick black -2 1', { bisht: 'camel', nod: -1 }],
  'card-lord': ['ghutra/long white fair slim straight arched narrow side moustache black 2 -1', { bisht: 'black', set: 1, nod: -1.5 }],
  'the-ghost': ['ghutra/down white light oval high straight narrow calm none black -1 0', { veil: 1, iris: '#7c8b93', bg: '#74808c' }],
  'uncle-abu-salem': ['shemagh/down white tan wide round bushy old laugh full white 1 2', { agal: 'none', farwa: 'camel' }],
  'grandpa-hamoud': ['taqiyah grey light round broad bushy old smile long white -1 3', { glasses: 1 }],
};

/** colour drape (/m: mirrored) skin head nose brow eye mouth lips open turn tilt */
const WOMEN = {
  lulwa: ['rose wrap light young small thin big smile coral 3 1 2', { cap: 'cream' }],
  joud: ['blue loose/m fair oval straight soft open grin rosy 5 -1 -3'],
  reem: ['black wrap/m tan slim long arched open side berry 0 2 -2'],
  dana: ['sand loose brown round round soft smile grin brick 3 -2 3', { cap: 'brown' }],
  shoug: ['teal wrap light sharp small raised open smile rosy 4 2 2', { glasses: 2 }],
  ghala: ['black loose fair young round thin big laugh coral 6 -1 3'],
  'umm-hala': ['plum wrap/m wheat wide wide straight calm smile nude 0 1 -2'],
  noura: ['olive wrap tan oval high strong calm side brick 3 2 0', { cap: 'black' }],
  sara: ['cream loose wheat slim small thin open smile rosy 4 -2 -2', { hair: 'brown' }],
  hind: ['black loose/m light oval small soft open smile rosy 4 1 -2'],
  lama: ['blue wrap brown young wide arched open grin berry 3 1 3'],
  amal: ['grey loose/m light round straight soft smile smile coral 3 -1 2', { cap: 'white' }],
  manal: ['brown wrap/m fair square round straight calm calm nude 0 -2 0', { glasses: 1 }],
  wijdan: ['black wrap deep sharp broad arched big side berry 0 2 2'],
  alanoud: ['black loose wheat long high strong narrow calm brick 5 -2 0', { edge: '#c9a56b', nod: -1 }],
  'umm-rayan': ['teal wrap/m tan heavy broad soft smile laugh nude 0 1 -3'],
  'umm-yazan': ['rose loose/m deep wide broad thin open grin brick 4 -1 2'],
  'umm-fahad': ['black wrap wheat round wide straight calm smile nude 0 1 0', { glasses: 2, nod: 1 }],
  'umm-khalid': ['plum loose brown heavy broad strong calm side berry 3 2 -2', { cap: 'black' }],
  'umm-saad': ['grey wrap tan round small soft old smile nude 0 1 2', { glasses: 1, cap: 'white', old: 1, lash: 0 }],
  'umm-rashid': ['olive loose/m fair wide round soft old smile nude 3 1 -1', { hair: 'grey', old: 1, lash: 0 }],
  haifa: ['cream wrap/m tan sharp straight arched open smile coral 0 -2 -2'],
  maha: ['blue loose light long small arched big calm rosy 5 2 2', { hair: 'brown' }],
  budoor: ['black wrap brown round small thin open laugh coral 0 -1 3', { edge: '#cfc8bb' }],
  aljohara: ['teal loose wheat oval high arched calm side berry 4 2 -1', { edge: '#e8dcc0' }],
  moudi: ['brown wrap light square long straight smile smile brick 3 -1 2', { cap: 'sand' }],
  hessa: ['black wrap/m tan long wide soft narrow calm brick 3 1 0', { glasses: 1, cap: 'grey', nod: 1.5 }],
  'lady-engineer': ['sand wrap wheat young small straight open grin rosy 0 1 -2', { helmet: 1, abaya: 'grey' }],
  'lady-doctor': ['blue wrap/m light oval straight soft calm smile nude 0 -2 2', { glasses: 2, abaya: 'white', with: 'stethoscope' }],
  'umm-sultan': ['black wrap/m tan square high strong old calm brick 4 -1 0', { edge: '#8d4a5c', hair: 'mixed', old: 1, lash: 0 }],
  'umm-miteb': ['plum wrap wheat heavy round arched smile side berry 0 2 1'],
  'umm-ghazi': ['brown loose deep wide broad strong narrow side brick 3 1 -1', { cap: 'black' }],
  'the-she-wolf': ['black loose/m wheat sharp high strong sly side brick 5 -1 2', { iris: '#b98330', edge: '#8b8780' }],
  'the-oryx': ['white loose tan slim small arched big calm coral 5 2 -2'],
  'lady-expert': ['rose wrap/m fair sharp high raised wink side rosy 0 -1 3'],
  shihana: ['sand wrap/m brown long high strong narrow side berry 3 -2 0', { cap: 'black', nod: -1 }],
  'the-queen': ['plum loose light oval high arched calm calm berry 5 1 0', { edge: '#d9a637', abaya: 'plum' }],
  'grandma-noura': ['black loose tan round broad soft old smile nude 4 -1 2', { hair: 'white', old: 1, lash: 0, glasses: 2 }],
  'everyones-mum': ['cream wrap brown heavy broad soft smile laugh brick 3 1 -3', { cap: 'white', old: 1, lash: 0 }],
  'eagle-eyes': ['black wrap/m fair oval small arched old smile nude 3 1 0', { iris: '#7a4a26', hair: 'grey', old: 1, lash: 0, abaya: 'brown' }],
};

const LIPS = { rosy: '#b5564f', nude: '#a3614c', berry: '#8f3b4a', coral: '#c4604f', brick: '#94442f' };
const BACKS = ['#cbb185', '#8ea3ae', '#d99b5f', '#8f9f86', '#c99a86', '#7f9f95', '#e0b653', '#a99bb0', '#a7a56f', '#c9a27c'];

function face(id, bg) {
  const [row, extra] = MEN[id] ?? WOMEN[id];
  const [a, b, skin, head, nose, brow, eye, mouth, c, d, turn, tilt] = row.split(' ');
  const same = { bg, skin, head, nose, brow, eye, mouth, turn: +turn, tilt: +tilt };
  if (MEN[id]) {
    const [wear, left, right] = a.split('/');
    return man({ ...same, wear, left, right, color: b, beard: c, hair: d, ...extra });
  }
  const [drape, m] = b.split('/');
  return woman({ ...same, tarha: a, drape, m, lip: LIPS[c], open: +d, ...extra });
}

fs.mkdirSync(OUT, { recursive: true });
let size = 0;
CHARACTERS.forEach(({ id }, i) => {
  const svg = face(id, BACKS[(i * 3) % 10]);
  size += svg.length;
  fs.writeFileSync(new URL(`${id}.svg`, OUT), svg);
});
console.log(`${CHARACTERS.length} faces, ${(size / 1024 / CHARACTERS.length).toFixed(1)} KB on average`);
