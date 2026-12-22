import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { config } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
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
            Content: { Simple: { Subject: utf8(subject), Body: { Text: utf8(text), Html: utf8(html) } } },
          })
        );
      } catch (err) {
        // The message of an SES error can contain the player's address
        throw new Error(`mail not sent: ${(err as Error).name}`);
      }
    },
  };
}

/** Amazon SES, or the console while developing. Null: this server sends no mail. */
export function createMailer(): Mailer | null {
  if (config.mailFrom) return sesMailer(config.mailFrom);
  if (config.nodeEnv !== 'development') return null;
  return { send: async ({ to, text }) => console.log(`[mail] to ${to}\n${text}`) };
}
