import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { config } from '../config.js';
import type { Job } from '../live/liveSide.js';
import type { Send } from '../net/sqs.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  /** `until`: nobody needs it later. */
  send(mail: Mail, until?: number): Promise<void>;
}

function sesMailer(from: string): Mailer {
  const client = new SESv2Client({});
  const utf8 = (Data: string) => ({ Data, Charset: 'UTF-8' });
  return {
    async send({ to, subject, text, html }) {
      try {
        await client.send(
          new SendEmailCommand({
            FromEmailAddress: `Kammelhom <${from}>`,
            Destination: { ToAddresses: [to] },
            Content: { Simple: { Subject: utf8(subject), Body: { Text: utf8(text), ...(html && { Html: utf8(html) }) } } },
          })
        );
      } catch (err) {
        // The message of an SES error can contain the player's address
        throw new Error(`mail not sent: ${(err as Error).name}`);
      }
    },
  };
}

/** SES refuses these for good, so trying again only repeats the error. */
export const isHopeless = (err: unknown): boolean => /MessageRejected|BadRequestException/.test((err as Error).message);

/** The worker sends it a moment later. It fails when it is not even in the queue. */
const queuedMailer = (jobs: Send<Job>): Mailer => ({
  async send(mail, until) {
    try {
      await jobs({ kind: 'mail', mail, until });
    } catch (err) {
      throw new Error(`mail not queued: ${(err as Error).name}`);
    }
  },
});

/** Amazon SES, through the worker if there is one, or the console while developing. Null: this server sends no mail. */
export function createMailer(jobs: Send<Job> | null = null): Mailer | null {
  if (config.mailFrom) return jobs ? queuedMailer(jobs) : sesMailer(config.mailFrom);
  if (config.nodeEnv !== 'development') return null;
  return { send: async ({ to, text }) => console.log(`[mail] to ${to}\n${text}`) };
}
