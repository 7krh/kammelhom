const API = 'https://discord.com/api/v10';

/** One call to Discord as the app's bot. Waits once when Discord asks to slow down. */
export type CallDiscord = <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;

export const discordCaller =
  (token: string): CallDiscord =>
  async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    for (let isRetry = false; ; isRetry = true) {
      const res = await fetch(API + path, {
        method,
        headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 429 && !isRetry) {
        const { retry_after: seconds } = (await res.json()) as { retry_after: number };
        await new Promise((ok) => setTimeout(ok, Math.min(seconds, 30) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Discord answered ${res.status} to ${method} ${path}`);
      return (res.status === 204 ? undefined : await res.json()) as T;
    }
  };
