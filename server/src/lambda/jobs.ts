import type { SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { watchErrors } from '../admin/errorLog.js';
import { Leagues } from '../leagues/leagues.js';
import type { Job } from '../live/liveSide.js';
import { createMailer, isHopeless, type Mailer } from '../mail/mailer.js';
import { backgroundDone } from '../net/background.js';
import { createGitHub, type GitHub } from '../reports/github.js';
import { Reports } from '../reports/reports.js';
import { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { tellAboutTickets } from '../support/news.js';
import { lambdaDb } from './db.js';

/** Does what waits in the jobs queue. What fails stays there and comes again. The options are for tests. */
export function createWorker(
  options: { db?: Db; mailer?: Mailer | null; github?: GitHub | null } = {}
): (event: SQSEvent) => Promise<SQSBatchResponse> {
  const { db = lambdaDb(), mailer = createMailer(), github = createGitHub() } = options;
  const errors = watchErrors(db, null);
  const accounts = new Accounts(db, new Leagues(db));
  const reports = new Reports(db, github);

  async function run(job: Job): Promise<void> {
    switch (job.kind) {
      case 'mail':
        if ((job.until ?? Infinity) <= Date.now()) return;
        if (!mailer) throw new Error('MAIL_FROM is not set');
        return mailer.send(job.mail);
      case 'reports':
        return reports.sendWaiting();
      case 'crashCount':
        return reports.sayCount(job.issue, job.count);
      case 'chores':
        await Promise.all([accounts.removeDue(), reports.sendWaiting(), tellAboutTickets(db)]);
        return;
      default:
        throw new Error('unknown job');
    }
  }

  return async ({ Records }) => {
    const batchItemFailures: SQSBatchResponse['batchItemFailures'] = [];
    for (const { messageId, body } of Records) {
      try {
        await run(JSON.parse(body) as Job);
      } catch (err) {
        if (isHopeless(err)) {
          console.error('[jobs] given up:', (err as Error).message);
          continue;
        }
        // Never the message itself: it can hold an address and a code
        console.error('[jobs] will try again:', err instanceof SyntaxError ? 'not JSON' : (err as Error).message);
        batchItemFailures.push({ itemIdentifier: messageId });
      }
    }
    await backgroundDone(5000);
    await errors.save();
    return { batchItemFailures };
  };
}
