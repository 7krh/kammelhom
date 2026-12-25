# The admin page

`/admin` is a page of its own, with its own script. Players never download it. Whoever has no role gets the same "not found"
page there as at any wrong address, and `/api/admin` answers like an address that does not exist. This only keeps it out of
sight: the code is public, and what protects it are the checks below. The admin Lambda sends the page (`server/src/admin/page.ts`).

## Who gets in

- **The owner** is set in `OWNER_LOGINS`: one person's exact Discord and Google logins. Nobody can give or take this in the page.
- **Everyone else** gets a role in the page under Team: admin, moderator or tester. The role is tied to the login they had then.
- A role works for 12 hours after signing in on the website with that Discord or Google login. After that, `/admin` sends staff
  to sign in again. Passwords, email codes and the Discord Activity never open it, so a stolen password is not enough.
- Signed out completely, staff see "not found" too: they sign in to the game first.
- Roles, seasons and penalties longer than a week need a sign-in from the last 15 minutes.
- Taking a role away works with the next request.

`packages/engine/src/staff.ts` says what each role may do (`staffCan`), and every route in `server/src/admin` asks for it.

## Rules

- Staff act only on people below them, and never on a report they are part of.
- Moderators only decide reports, with at most a week, and do not see who reported.
- Penalties per hour are limited: 10 for a moderator, 30 for an admin. Reaching it stops them and tells the owner on Discord.
- Everything staff does is written down in the same write, with ids. Names are looked up when it is read, and what a deleted
  player was called is removed.
- The page never shows cards of a running match, email addresses, or ids at Discord and Google of other people.

## Losing the login

Sign in with the other login in `OWNER_LOGINS`. If both are lost, change that secret on GitHub and release again. The GitHub
account is therefore the real key: keep two-step sign-in on.

## Dev

Dev has no team of its own. It learns the role from the real site with the pass, see [one-sign-in.md](one-sign-in.md).

## The dev site switch

On the real site, the owner turns the dev site on and off under Servers. The server starts the job `dev-site.yml` on
GitHub, which needs `GITHUB_SWITCH_TOKEN`: a fine-grained token for this repository with "Actions: read and write", kept
in the parameter `/kammelhom-prod/GITHUB_SWITCH_TOKEN` on AWS. Without it the page links to the job instead.

Asleep, dev has no game server, but its menu, accounts and admin page stay up. For a quick test, the owner turns only the game
server off and on in dev's own admin page, under Servers.

## Watching a game

`GET /admin/games/:id/watch` answers with what a spectator sees, and the page asks again every second. Nobody joins the
table, so no player notices and no seat or timer is touched. Hidden cards are for no role: staff play too, and could tell
a friend. Nobody ends or empties a match that counts and that they play in. Private tables of friends are for admins and the owner.

## Finished games

`server/src/games/finished.ts` saves every match between people for 90 days: `GAME#<id>` with its rounds, listed by day in
the index, and one `PLAYED_BY#<user>` line per person. They hold ids only. Matches from before 2026-12-24 are not there.

**Replays:** `replayOf` in the engine writes each round down as it ends (two letters per card), and the table carries them
along, also to another server. When the match is over they are saved beside it as `GAME#<id>` / `REPLAY`, about 2 KB. The
four players find theirs under `GET /me/games`, without anybody's account id. Matches from before this have no cards.

`server/src/games/film.ts` also records the table itself: every state sent to the room, as differences, with the time and
without names, 5 to 20 KB packed. `ReplayTable.tsx` plays that on the real `GameTable`, from any seat. Longer than 300 KB
packed, or older than 2026-12-25, and only the simple list of cards is shown. "A better card" (`hints.ts`) is worked out
in the browser from what that player could see, never from the other hands.

## Signs, never proof

Nothing happens by itself because of these.

- **Networks** (`net/networks.ts`, owner only): the country CloudFront tells us, and a keyed code of the address. The
  address is never kept, and the rest goes after 30 days. Players of the Activity come through Discord, so they have none.
- **Odd pairs:** two people who met at least 8 times against each other in a season, and one won 90% or more. They show
  above the reports until somebody says it is fine, which starts their count again.

## Settings, plans and posts

They live in one item, `SITE`, and every server keeps a copy. A change reaches the others at once, and at the latest
after 30 seconds.

- **How games play** (`play`): when ranked is open, seconds for a turn, and how long people wait before computers come.
  Only the owner changes it (`settings`), and it counts for new matches and searches. `RANKED_HOURS` is only the start value.
- **Plans** (`plans`): a message or a pause with a start and an end. No job runs for them: each server asks whether one is
  running now.
- **Discord posts** go to the updates room, for the owner only, with a new sign-in and at most five an hour.

## Support

Players write to the team from the menu, the table and the settings, and read the answers there (`server/src/support/tickets.ts`).

- Owner and admins only (`support`). An admin does not see what staff of their own rank or above wrote.
- Two states: waiting, or done. An answer finishes it, and it waits again when the player writes more.
- A message proves nothing about who owns another account. No action here gives anybody access to one.
- Nothing becomes public by itself. Only the owner can publish, with a fresh sign-in and in new words. The worker makes the issue.
- The staff channel hears how many new ones came, at most once an hour and without what they say (`support/news.ts`). It needs
  `DISCORD_STAFF_CHANNEL`.
- Kept for 90 days after the last line, 30 for guests. They go with the account, and are in its download without the notes.
- The log says who answered whom, never what.

## Errors and problems

`errorLog.ts` keeps what the servers write to `console.error` for 14 days, the same ones together and through the same
cleaning as problem reports. Crashes that players send, and what was published from support, stay readable in the page for 30 days.

## Warnings

A warning is a message the player has to close, and it counts for 90 days (`WARNING_MS`). After three the page proposes
a penalty; nothing happens by itself. A new message waits until the last warning or penalty was read. The watch list is a
mark on the account that players never see, also not in their download.

## Points and undone matches

Only the owner changes them (`ranks`), with a new sign-in and never for themselves.

- **Points:** the hidden skill moves as far as the points, or the next matches would pull them back.
- **Reset:** the season starts again, as if they had never played ranked.
- **Undo:** all four lose or get back what the match had changed, and later matches stay. One of the first matches of a
  season only lowers the count, because points come after the last of them. It skips whoever was reset since.

The totals of matches played and won in the profile stay as they are.

## Bans and logins

A running ban follows the login. When an account is deleted or a login is taken off it, `BANNED#<keyed hash>` keeps the
penalties until they end, and the next account of that login gets them. Guests have no login, so this cannot stop them.

## The list of players

`GET /admin/players` reads everybody (up to 5000), keeps the list for 15 seconds, and filters and sorts it in memory.
Past that number it needs lists of its own in the database.
