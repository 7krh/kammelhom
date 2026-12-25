import {
  Activity, CalendarDays, ChartColumn, FlaskConical, Flag, History, LifeBuoy, Megaphone, Settings, ShieldCheck, Spade, Users,
  type LucideIcon,
} from 'lucide-react';
import type { StaffAction } from '@kammelhom/engine';
import type { Section } from './route';

export interface Item { section: Section; name: string; icon: LucideIcon; needs?: StaffAction }
export interface Group { name: string; icon: LucideIcon; items: Item[] }

const GROUPS: Group[] = [
  { name: 'الرئيسية', icon: ChartColumn, items: [{ section: 'overview', name: 'نظرة عامة', icon: ChartColumn, needs: 'overview' }] },
  {
    name: 'الناس',
    icon: Users,
    items: [
      { section: 'players', name: 'اللاعبين', icon: Users, needs: 'players' },
      { section: 'reports', name: 'البلاغات', icon: Flag, needs: 'reports' },
      { section: 'support', name: 'الدعم', icon: LifeBuoy, needs: 'support' },
    ],
  },
  {
    name: 'اللعب',
    icon: Spade,
    items: [
      { section: 'games', name: 'الجلسات', icon: Spade, needs: 'games' },
      { section: 'seasons', name: 'المواسم', icon: CalendarDays, needs: 'seasons' },
    ],
  },
  {
    name: 'التشغيل',
    icon: Settings,
    items: [
      { section: 'site', name: 'الموقع', icon: Megaphone, needs: 'site' },
      { section: 'health', name: 'السيرفرات', icon: Activity, needs: 'health' },
      { section: 'tools', name: 'أدوات التجربة', icon: FlaskConical, needs: 'tools' },
    ],
  },
  {
    name: 'الإدارة',
    icon: ShieldCheck,
    items: [
      { section: 'team', name: 'الفريق', icon: ShieldCheck, needs: 'team' },
      { section: 'history', name: 'السجل', icon: History },
    ],
  },
];

export type Can = (action: StaffAction) => boolean;

/** What this person may open. The history is for everyone: without `log` it holds only their own actions. The test tools exist only on dev. */
export const groupsFor = (can: Can, site: 'real' | 'dev'): Group[] =>
  GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => (!i.needs || can(i.needs)) && (i.section !== 'tools' || site === 'dev')),
  })).filter((g) => g.items.length > 0);

/** Something on a page that has no place in the menu. `at`: the test id of its card. */
interface Thing { section: Section; id?: string; name: string; needs: StaffAction; at?: string }
const THINGS: Thing[] = [
  { section: 'games', id: 'past', name: 'الصكات اللي خلصت', needs: 'pastGames' },
  { section: 'overview', name: 'ساعات الزحمة', needs: 'overview', at: 'admin-hours' },
  { section: 'site', name: 'رسالة للكل', needs: 'site', at: 'admin-message' },
  { section: 'site', name: 'توقيف اللعب', needs: 'site', at: 'admin-pause' },
  { section: 'site', name: 'أشياء مجدولة', needs: 'site', at: 'admin-plans' },
  { section: 'site', name: 'ساعات التنافسي', needs: 'site', at: 'admin-play' },
  { section: 'site', name: 'وقت الدور والانتظار', needs: 'site', at: 'admin-play' },
  { section: 'site', name: 'كلمات ممنوعة', needs: 'site', at: 'admin-words' },
  { section: 'site', name: 'منشور في ديسكورد', needs: 'settings', at: 'admin-discord' },
  { section: 'health', name: 'أخطاء السيرفرات', needs: 'health', at: 'admin-errors' },
  { section: 'health', name: 'اللي راح لـ GitHub', needs: 'health', at: 'admin-problems' },
];

/** Letters that people write in more than one way become one sign. Only for comparing. */
export const plain = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625\u0627]/g, 'A')
    .replace(/[\u0629\u0647]/g, 'H')
    .replace(/[\u0649\u064A]/g, 'Y');

export interface Place { section: Section; id?: string; name: string; at?: string }

/** Pages and things on them, by any part of the name in either language. */
export function findPlaces(text: string, groups: Group[], can: Can, translate: (name: string) => string): Place[] {
  const asked = plain(text);
  if (!asked) return [];
  const all: Place[] = [...groups.flatMap((g) => g.items.map(({ section, name }) => ({ section, name }))), ...THINGS.filter((x) => can(x.needs))];
  return all.filter((p) => plain(p.name).includes(asked) || plain(translate(p.name)).includes(asked));
}
