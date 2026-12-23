import { config } from '../config.js';
import { update, type Db, type Item } from '../store/db.js';
import type { CallDiscord } from './rest.js';
import { UPDATES, type UpdateNote } from './updates.js';

/** The notes that were posted, or left out because they are older than the first post. Shared by all servers. */
const POSTED = { pk: 'DISCORD', sk: 'UPDATES' };
type Posted = Item & { ids: string[] };

/** Reads from the right wherever Discord puts it, also with numbers and Latin words inside. */
const rtl = (text: string): string => `\u200F\u2067${text}\u2069`;

export function updateMessage({ ar, en }: UpdateNote): object {
  const site = config.publicUrl.startsWith('https://') ? config.publicUrl : null;
  return {
    embeds: [
      {
        color: 0xe3ac36,
        title: rtl(ar.title),
        description: [
          ...ar.points.map((p) => rtl(`• ${p}`)),
          '',
          `-# **${en.title}**`,
          ...en.points.map((p) => `-# • ${p}`),
        ].join('\n'),
        ...(site && { image: { url: `${site}/assets/discord/update.png` } }),
      },
    ],
    ...(site && {
      components: [{ type: 1, components: [{ type: 2, style: 5, label: 'العب الحين · Play now', url: site }] }],
    }),
    allowed_mentions: { parse: [] },
  };
}

/** Takes the oldest note nobody posted yet, so no other server posts it too. The first time ever only the newest counts. */
async function claimNext(db: Db, notes: UpdateNote[]): Promise<UpdateNote | null> {
  let next: UpdateNote | undefined;
  await update<Posted>(db, POSTED, (posted) => {
    next = posted ? notes.filter((n) => !posted.ids.includes(n.id)).pop() : notes[0];
    return next ? { ...POSTED, ids: posted ? [...posted.ids, next.id] : notes.map((n) => n.id) } : null;
  });
  return next ?? null;
}

/** Posts what is new in this version, once, whichever server comes first. */
export async function announceUpdates(
  { call, db, channelId }: { call: CallDiscord; db: Db; channelId: string },
  notes = UPDATES
): Promise<void> {
  for (let note; (note = await claimNext(db, notes)); ) {
    const { id } = note;
    try {
      await call('POST', `/channels/${channelId}/messages`, updateMessage(note));
    } catch (err) {
      const { message } = err as Error;
      console.error(`[discord] update ${id} not posted:`, message);
      // Only a refusal is certain. After a timeout or a 5xx the post may still be there
      if (/^Discord answered 4/.test(message)) {
        await update<Posted>(db, POSTED, (posted) => posted && { ...posted, ids: posted.ids.filter((i) => i !== id) });
      }
      return;
    }
  }
}
