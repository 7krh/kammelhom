import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';

/** Puts a message in a queue. Fails when it is not in there after a short while. */
export type Send<T> = (message: T, delaySec?: number) => Promise<void>;

const LONGEST_MS = 3000;
let client: SQSClient | undefined;

export const sendTo =
  <T>(url: string): Send<T> =>
  async (message, delaySec) => {
    client ??= new SQSClient({ maxAttempts: 2 });
    const command = new SendMessageCommand({ QueueUrl: url, MessageBody: JSON.stringify(message), DelaySeconds: delaySec });
    await client.send(command, { abortSignal: AbortSignal.timeout(LONGEST_MS) });
  };
