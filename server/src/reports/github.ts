import { config } from '../config.js';

export interface GitHub {
  /** Returns the number of the new issue. */
  createIssue(issue: { title: string; body: string; labels: string[] }): Promise<number>;
  comment(issue: number, body: string): Promise<void>;
}

async function post(path: string, body: object): Promise<unknown> {
  const res = await fetch(`https://api.github.com/repos/${config.githubRepo}/issues${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.githubToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'kammelhom',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  return res.json();
}

/** Null when no repository or token is set: reports then wait in the database. */
export const createGitHub = (): GitHub | null =>
  config.githubRepo && config.githubToken
    ? {
        createIssue: async (issue) => ((await post('', issue)) as { number: number }).number,
        comment: async (issue, body) => void (await post(`/${issue}/comments`, { body })),
      }
    : null;
