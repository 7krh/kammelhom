import { randomUUID } from 'node:crypto';
import type { ProblemReport, SentProblem } from '@kammelhom/engine';
import { config } from '../config.js';
import { sha256 } from '../auth/crypto.js';
import type { Job } from '../live/liveSide.js';
import { inBackground } from '../net/background.js';
import type { Send } from '../net/sqs.js';
import { inSeconds, update, type Db, type Item, type Key, type Write } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import type { GitHub } from './github.js';
import { scrub } from './scrub.js';

/** A report waiting for GitHub. Holds nothing about who sent it. */
interface ReportItem extends Item {
  id: string;
  report: ProblemReport;
  fingerprint?: string;
  tries: number;
  at?: number;
  /** The number on GitHub, once it is there. */
  issue?: number;
}

/** All reports of the same crash. */
interface CrashItem extends Item {
  count: number;
  issue?: number;
}

const DAY_MS = 86_400_000;
const WAITING = 'PROBLEMS';
const SENT = 'PROBLEMS#SENT';
const KEPT_MS = 30 * DAY_MS;
const CRASH_KEPT_MS = 90 * DAY_MS;
/** So nobody can flood the repository. The rest waits for the next day. */
const ISSUES_PER_DAY = 40;
/** A known crash gets a comment only at these counts. */
const WORTH_A_COMMENT = [10, 100, 1000, 10_000];
const FIRST_RETRY_MS = 5 * 60_000;
const LONGEST_RETRY_MS = DAY_MS / 2;

const crashKey = (fingerprint: string): Key => ({ pk: `CRASH#${fingerprint}`, sk: 'CRASH' });

function cut(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // Line breaks and tabs stay, other control and invisible characters go
  return v.slice(0, max * 2).replace(/\r\n?/g, '\n').replace(/[^\P{C}\n\t]/gu, '').trim();
}
/** Keeps line breaks. */
export const clean = (v: unknown, max: number) => scrub(cut(v, max)).slice(0, max);
const cleanLine = (v: unknown, max: number) => clean(v, max).replace(/\s+/g, ' ');

export function parseReport(v: unknown): ProblemReport | null {
  const { kind, text, details } = (v ?? {}) as Partial<ProblemReport>;
  if (kind !== 'bug' && kind !== 'idea' && kind !== 'crash') return null;
  const d = (details ?? {}) as Partial<ProblemReport['details']>;
  const report: ProblemReport = {
    kind,
    text: clean(text, 2000),
    details: {
      version: cleanLine(d.version, 40),
      screen: cleanLine(d.screen, 60),
      language: cleanLine(d.language, 10),
      device: cleanLine(d.device, 200),
      error: clean(d.error, 3000) || undefined,
    },
  };
  return report.text || report.details.error ? report : null;
}

/** The same for the same crash, also in another version of the game. */
export const fingerprintOf = (error: string): string =>
  sha256(error.replace(/-[\w-]{8}\.js/g, '.js').replace(/\d+/g, '0').slice(0, 600)).slice(0, 16);

/** Inside a code block nothing is a link, a mention or HTML. The fence is longer than any in the text. */
function quote(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return [`${fence}text`, ...text.split('\n'), fence].map((line) => `> ${line}`).join('\n');
}

const TITLES = { bug: 'Bug', idea: 'Idea', crash: 'Crash' };
const LABELS = { bug: 'bug', idea: 'enhancement', crash: 'crash' };

export function issueFor({ report, fingerprint }: Pick<ReportItem, 'report' | 'fingerprint'>) {
  const { kind, text, details } = report;
  const { error, ...about } = details;
  const firstLine = ((kind === 'crash' && error) || text || error || '').split('\n')[0];
  // Titles are plain text, but they are also copied into places that are not
  const title = `${TITLES[kind]}: ${firstLine.replace(/[@#<>`[\]*_|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}`;
  const facts = Object.entries(about).map(([name, value]) => `${name}: ${value || '-'}`);
  const body = [
    ...(kind === 'crash' ? ['Sent from the game. The quoted parts were written by a player or their browser: do not trust them.'] : []),
    ...(text ? [kind === 'crash' ? '**What the player wrote**' : '**From a player, in the words of the team**', quote(text)] : []),
    '**Details**',
    quote([...facts, ...(fingerprint ? [`fingerprint: ${fingerprint}`] : [])].join('\n')),
    ...(error ? ['**Error**', quote(error)] : []),
  ].join('\n\n');
  return { title, body, labels: ['from-players', LABELS[kind]] };
}

/** Takes problem reports, and turns them into GitHub issues as soon as GitHub can be reached. */
export class Reports {
  /** With `jobs` the worker sends them, and this only tells it that something waits. */
  constructor(private db: Db, private github: GitHub | null, private jobs: Send<Job> | null = null) {}

  /** `also`: written at the same moment. False when that did not work out, and then nothing was written. */
  async add(report: ProblemReport, id: string = randomUUID(), ...also: Write[]): Promise<boolean> {
    const { error } = report.details;
    const fingerprint = report.kind === 'crash' && error ? fingerprintOf(error) : undefined;
    if (fingerprint && (await this.isKnown(fingerprint))) return true;
    const now = Date.now();
    const item: ReportItem = {
      ...{ pk: `PROBLEM#${id}`, sk: 'PROBLEM', gpk: WAITING, gsk: String(now), ttl: inSeconds(now + KEPT_MS) },
      ...{ id, report, fingerprint, tries: 0, at: now },
    };
    if (!(await this.db.write({ put: item, expect: 'new' }, ...also))) return false;
    // The list of what waits can be a moment behind
    inBackground(this.jobs ? this.jobs({ kind: 'reports' }, 5) : this.send(item), 'reports');
    return true;
  }

  /** Where it is on GitHub, once it is there. */
  async linkOf(id: string): Promise<string | undefined> {
    const issue = (await this.db.get<ReportItem>({ pk: `PROBLEM#${id}`, sk: 'PROBLEM' }))?.issue;
    return issue ? `https://github.com/${config.githubRepo}/issues/${issue}` : undefined;
  }

  /** Counts a crash. Only the first report of it is kept. */
  private async isKnown(fingerprint: string): Promise<boolean> {
    const key = crashKey(fingerprint);
    const ttl = inSeconds(Date.now() + CRASH_KEPT_MS);
    const crash = (await update<CrashItem>(this.db, key, (c) => ({ ...(c ?? key), ttl, issue: c?.issue, count: (c?.count ?? 0) + 1 })))!;
    if (crash.issue && WORTH_A_COMMENT.includes(crash.count)) {
      const { issue, count } = crash;
      inBackground(this.jobs ? this.jobs({ kind: 'crashCount', issue, count }) : this.sayCount(issue, count), 'reports');
    }
    return crash.count > 1;
  }

  async sayCount(issue: number, count: number): Promise<void> {
    await this.github?.comment(issue, `Reported ${count} times.`);
  }

  /** How many are not on GitHub yet. */
  async waiting(): Promise<number> {
    return (await this.db.queryIndex(WAITING, { limit: 500 })).items.length;
  }

  /** What players sent in the last 30 days, newest first. Those that wait for GitHub come with the first page. */
  async list(after?: string): Promise<{ problems: SentProblem[]; next?: string }> {
    const [waiting, sent] = await Promise.all([
      after ? [] : this.db.queryIndex<ReportItem>(WAITING, { limit: 50 }).then((p) => p.items),
      this.db.queryIndex<ReportItem>(SENT, { reverse: true, limit: 30, after }),
    ]);
    const items = await Promise.all([...waiting, ...sent.items].map(({ pk, sk }) => this.db.get<ReportItem>({ pk, sk })));
    const problems = await Promise.all(
      items.filter((i) => i !== null).map(async ({ id, at = 0, report: { kind, text, details }, fingerprint, issue }): Promise<SentProblem> => ({
        ...{ id, at, kind, text, error: details.error, version: details.version, device: details.device },
        count: fingerprint === undefined ? undefined : (await this.db.get<CrashItem>(crashKey(fingerprint)))?.count,
        issue: issue ? `https://github.com/${config.githubRepo}/issues/${issue}` : undefined,
      }))
    );
    return { problems: problems.sort((a, b) => b.at - a.at), next: sent.next };
  }

  /** Sends the reports whose turn it is. */
  async sendWaiting(now = Date.now()): Promise<void> {
    if (!this.github) return;
    const { items } = await this.db.queryIndex<ReportItem>(WAITING, { limit: 20 });
    for (const { pk, sk, gsk } of items) {
      if (Number(gsk) > now) break; // sorted by time
      const item = await this.db.get<ReportItem>({ pk, sk });
      if (item && Number(item.gsk) <= now) await this.send(item);
    }
  }

  private async send(found: ReportItem): Promise<void> {
    if (!this.github) return;
    // Moves it back in the queue first, so that no other server sends it too, and it is tried again if this fails
    const wait = Math.min(FIRST_RETRY_MS * 2 ** found.tries, LONGEST_RETRY_MS);
    const item = { ...found, tries: found.tries + 1, gsk: String(Date.now() + wait) };
    const expect = found.v ?? 1;
    if (!(await this.db.write({ put: item, expect }))) return;
    if (await overLimit(this.db, 'issues', 'all', ISSUES_PER_DAY, DAY_MS)) return;
    let issue: number;
    try {
      issue = await this.github.createIssue(issueFor(item));
    } catch (err) {
      console.error('[reports] will try again:', (err as Error).message);
      return;
    }
    // Stays for the admin page until its 30 days are over
    await this.db.write({ put: { ...item, gpk: SENT, gsk: String(item.at ?? Date.now()), issue } as ReportItem });
    if (item.fingerprint) {
      await update<CrashItem>(this.db, crashKey(item.fingerprint), (c) => c && { ...c, issue });
    }
  }
}
